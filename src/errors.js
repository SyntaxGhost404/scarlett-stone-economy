/** Errors thrown with a user-facing message (validation failures, insufficient funds, …). */
export class UserError extends Error {
    constructor(message, { title } = {}) {
        super(message);
        this.name = 'UserError';
        this.title = title;
    }
}
