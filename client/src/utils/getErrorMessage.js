// The server explains what went wrong in the response body
export const getErrorMessage = (error) => error.response?.data?.message || error.message
