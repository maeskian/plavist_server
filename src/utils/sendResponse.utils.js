/**
 * Standard API response: { success, data, message, error }
 */

export const sendSuccessRes = (
  res,
  statusCode = 200,
  message = "Request successful",
  data = {},
) => {
  res.status(statusCode).json({
    success: true,
    message,
    data,
    error: null,
  });
};

export const sendErrorRes = (
  res,
  statusCode = 500,
  error,
  message = "Internal Server Error",
) => {
  res.status(statusCode).json({
    success: false,
    message,
    data: null,
    error: error?.message || error || message,
  });
};

export const sendValidationRes = (
  res,
  errors,
  message = "Validation Error",
) => {
  res.status(400).json({
    success: false,
    message,
    data: null,
    error: errors,
  });
};

export const sendPaginatedResponse = (
  res,
  data,
  pagination,
  message = "Success",
) => {
  res.status(200).json({
    success: true,
    message,
    data,
    pagination,
    error: null,
  });
};
