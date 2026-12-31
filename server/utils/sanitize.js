import xss from 'xss'

// Formatting that the course description editor (Quill) can produce
const FORMATTING_TAGS = [
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'span', 'blockquote', 'code', 'pre',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ol', 'ul', 'sub', 'sup'
]

const filter = new xss.FilterXSS({
    whiteList: {
        ...Object.fromEntries(FORMATTING_TAGS.map(tag => [tag, ['class']])),
        li: ['class', 'data-list'],
        a: ['class', 'href']
    },
    // Remove other tags, and for these also what is inside them
    stripIgnoreTag: true,
    stripIgnoreTagBody: ['script', 'style', 'textarea', 'option', 'noscript'],
    css: false,
    safeAttrValue: (tag, name, value) => {
        const text = xss.friendlyAttrValue(value).trim()
        if (name === 'href' && !/^(https?:\/\/|mailto:)/i.test(text)) {
            return ''
        }
        return xss.escapeAttrValue(text)
    }
})

// Links in a description open in a new tab, without access to this one
const addLinkAttributes = (html) =>
    html.replace(/<a(?=[\s>])/g, '<a target="_blank" rel="noopener noreferrer"')

// The client renders descriptions as HTML, so scripts must never reach it
export const sanitizeDescription = (html) => addLinkAttributes(filter.process(String(html ?? '')))
