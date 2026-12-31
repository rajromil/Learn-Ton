import sanitizeHtml from 'sanitize-html'

// Formatting that the course description editor (Quill) can produce
const options = {
    allowedTags: [
        'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'span', 'blockquote', 'code', 'pre',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ol', 'ul', 'li', 'sub', 'sup'
    ],
    allowedAttributes: {
        a: ['href', 'target', 'rel'],
        li: ['data-list'],
        '*': ['class']
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
        a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' })
    }
}

// The client renders descriptions as HTML, so scripts must never reach it
export const sanitizeDescription = (html) => sanitizeHtml(String(html ?? ''), options)
