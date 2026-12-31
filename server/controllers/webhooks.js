import mongoose from "mongoose";
import { Webhook } from "svix";
import { getStripe } from "../configs/stripe.js";
import { CourseProgress } from "../models/CourseProgress.js";
import { Purchase } from "../models/Purchase.js";
import User from "../models/User.js";
import { completePurchase } from "../utils/enrollment.js";
import { upsertUser, userFromWebhook } from "../utils/syncUser.js";


// Clerk and Stripe send a webhook again when the answer is not 2xx, so:
// 400 = signature is wrong, 500 = try again later, 200 = handled or not relevant


// API Controller Function to Manage Clerk User with database
export const clerkWebhooks = async (req, res) => {

  let event

  try {

    // Create a Svix instance with clerk webhook secret.
    const whook = new Webhook(process.env.CLERK_WEBHOOK_SECRET)

    // Verifying the signature of the raw request body
    event = whook.verify(req.body, {
      "svix-id": req.headers["svix-id"],
      "svix-timestamp": req.headers["svix-timestamp"],
      "svix-signature": req.headers["svix-signature"]
    })

  } catch (error) {
    console.warn('Clerk webhook rejected:', error.message)
    return res.status(400).json({ success: false, message: 'Invalid webhook signature' })
  }

  try {

    const { data, type } = event

    // Switch Cases for differernt Events
    switch (type) {

      case 'user.created': {
        await upsertUser(data.id, userFromWebhook(data))
        break;
      }

      case 'user.updated': {
        // No upsert: a late event must not bring back a deleted user
        await User.findByIdAndUpdate(data.id, { $set: userFromWebhook(data) })
        break;
      }

      case 'user.deleted': {
        // Purchases stay, because they are payment records
        await User.findByIdAndDelete(data.id)
        await CourseProgress.deleteMany({ userId: data.id })
        break;
      }

      default:
        break;
    }

    res.json({})

  } catch (error) {
    console.error('Clerk webhook failed:', error)
    res.status(500).json({ success: false, message: 'Webhook could not be processed' })
  }
}


// Find our purchase from a Stripe checkout session or payment intent
const findPurchase = async (object) => {

  let purchaseId = object.metadata?.purchaseId

  // Payments started before the id was saved on the payment intent
  if (!purchaseId && object.object === 'payment_intent') {
    const sessions = await getStripe().checkout.sessions.list({ payment_intent: object.id })
    purchaseId = sessions.data[0]?.metadata?.purchaseId
  }

  return mongoose.isObjectIdOrHexString(purchaseId) ? Purchase.findById(purchaseId) : null
}


// Stripe Webhooks to Manage Payments Action
export const stripeWebhooks = async (request, response) => {

  let event;

  try {
    event = getStripe().webhooks.constructEvent(
      request.body, request.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET
    );
  }
  catch (error) {
    console.warn('Stripe webhook rejected:', error.message)
    return response.status(400).json({ success: false, message: 'Invalid webhook signature' });
  }

  try {

    const object = event.data.object

    // Handle the event
    switch (event.type) {

      // Payment confirmed
      case 'payment_intent.succeeded':
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {

        // Bank payments complete the checkout before the money arrives
        if (object.object === 'checkout.session' && object.payment_status === 'unpaid') break;

        const purchase = await findPurchase(object)

        if (purchase) await completePurchase(purchase)
        else console.warn(`Stripe event ${event.id} does not belong to a purchase`)

        break;
      }

      // Payment failed. The user can still pay in the same checkout.
      case 'payment_intent.payment_failed':
      case 'checkout.session.async_payment_failed': {
        const purchase = await findPurchase(object)
        if (purchase) await Purchase.updateOne({ _id: purchase._id, status: 'pending' }, { $set: { status: 'failed' } })
        break;
      }

      // The user left the checkout without paying
      case 'checkout.session.expired': {
        const purchase = await findPurchase(object)
        if (purchase) {
          await Purchase.updateOne({ _id: purchase._id, status: { $in: ['pending', 'failed'] } }, { $set: { status: 'expired' } })
        }
        break;
      }

      default:
        console.log(`Unhandled event type ${event.type}`);
    }

    // Return a response to acknowledge receipt of the event
    response.json({ received: true });

  } catch (error) {
    console.error(`Stripe event ${event.id} failed:`, error)
    response.status(500).json({ success: false, message: 'Webhook could not be processed' })
  }
}
