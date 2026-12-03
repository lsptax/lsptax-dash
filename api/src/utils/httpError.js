/** An Error the central errorHandler sends with this status. `details` goes in the JSON body too. */
export function httpError(statusCode, message, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
}
