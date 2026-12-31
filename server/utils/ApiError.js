// An error whose message is safe to send to the client, with its HTTP status
export default class ApiError extends Error {
    constructor(status, message) {
        super(message)
        this.status = status
    }
}
