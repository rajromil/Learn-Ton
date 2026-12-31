// YouTube video id from any common link (watch, youtu.be, embed, shorts, live) or a bare id
export const getVideoId = (url = '') => {

    const value = url.trim()

    if (/^[\w-]{11}$/.test(value)) return value

    try {
        const { hostname, pathname, searchParams } = new URL(value)
        if (!/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(hostname)) return null

        const id = searchParams.get('v') || pathname.split('/').filter(Boolean).pop()
        return /^[\w-]{11}$/.test(id) ? id : null
    } catch {
        return null
    }
}
