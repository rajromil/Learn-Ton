import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { sanitizeDescription } from '../utils/sanitize.js'

// Vercel does not let a CommonJS package require() an ES module. A dependency that
// does so works locally on Node 22 and makes every request fail after a deploy.
test('the app loads where require() of ES modules is not available', () => {
    const output = execFileSync(process.execPath, [
        '--no-experimental-require-module', '--input-type=module',
        '-e', "await import('./app.js'); console.log('loaded'); process.exit(0)"
    ], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' })

    assert.match(output, /loaded/)
})

test('descriptions keep editor formatting', () => {
    const html = '<h2 class="ql-align-center">Hi</h2><p><strong>a</strong><br><em>b</em></p><ol><li data-list="bullet">x</li></ol>'
    assert.equal(sanitizeDescription(html), html)
    assert.equal(
        sanitizeDescription('<a href="https://example.com/?a=1&b=2" target="_self">x</a>'),
        '<a target="_blank" rel="noopener noreferrer" href="https://example.com/?a=1&b=2">x</a>'
    )
    assert.equal(sanitizeDescription('1 &lt; 2 &amp; 3'), '1 &lt; 2 &amp; 3')
    assert.equal(sanitizeDescription(undefined), '')
})

test('descriptions lose anything that can run code', () => {
    const attacks = [
        '<script>alert(1)</script>', '<ScRiPt src=//x.test></sCrIpT>', '<img src=x onerror=alert(1)>',
        '<svg/onload=alert(1)>', '<svg><script>alert(1)</script></svg>', '<iframe src="javascript:alert(1)"></iframe>',
        '<a href="javascript:alert(1)">x</a>', '<a href="java&#115;cript:alert(1)">x</a>',
        '<a href="java\tscript:alert(1)">x</a>', '<a href=" &#x6A;avascript:alert(1)">x</a>',
        '<a href="data:text/html,<script>alert(1)</script>">x</a>', '<p onclick="alert(1)">x</p>',
        '<p class="a" onmouseover=alert(1)>x</p>', '<p style="background:url(javascript:alert(1))">x</p>',
        '<math><mtext><style><img src onerror=alert(1)></style></mtext></math>',
        '<p class=\'"><img src=x onerror=alert(1)>\'>x</p>', '<style>*{color:red}</style>'
    ]
    for (const attack of attacks) {
        const clean = sanitizeDescription(attack)
        // Every tag left must be an allowed one with only allowed, quoted attributes
        const rest = clean.replace(/<\/?(p|a|span|br)(\s(class|href|target|rel)(="[^"<>]*")?)*\s*\/?>/g, '')
        assert.doesNotMatch(rest, /</, `${attack} became ${clean}`)
        assert.doesNotMatch(clean, /href="(?!https?:|mailto:)/i, `${attack} became ${clean}`)
    }
})
