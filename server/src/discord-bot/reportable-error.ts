export class ReportableError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, ReportableError.prototype);
    this.name = 'ReportableError';
  }
}
