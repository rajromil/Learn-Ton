import Stripe from 'stripe'

let stripeInstance

// Created on first use, so a missing key fails the payment request and not the whole server
export const getStripe = () => {

    if (!stripeInstance) {

        const options = {}

        // Only for local testing against a Stripe stand-in such as stripe-mock
        if (process.env.STRIPE_API_BASE) {
            const url = new URL(process.env.STRIPE_API_BASE)
            Object.assign(options, { host: url.hostname, port: url.port, protocol: url.protocol.replace(':', '') })
        }

        stripeInstance = new Stripe(process.env.STRIPE_SECRET_KEY, options)
    }

    return stripeInstance
}
