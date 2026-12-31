// Currencies that Stripe charges in whole units instead of cents
// https://docs.stripe.com/currencies#zero-decimal
const ZERO_DECIMAL = new Set([
    'bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'vnd', 'vuv', 'xaf', 'xof', 'xpf'
])

export const getCurrency = () => (process.env.CURRENCY || 'usd').trim().toLowerCase()

const isZeroDecimal = (currency) => ZERO_DECIMAL.has(currency)

// Price after discount, rounded to what the currency can represent
export const discountedPrice = ({ coursePrice, discount }, currency = getCurrency()) => {
    const price = coursePrice - (discount * coursePrice) / 100
    return Number(price.toFixed(isZeroDecimal(currency) ? 0 : 2))
}

// Amount in the smallest unit of the currency, as Stripe expects it
export const toStripeAmount = (amount, currency = getCurrency()) =>
    Math.round(isZeroDecimal(currency) ? amount : amount * 100)
