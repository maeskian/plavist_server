/**
 * @param {import('express').Response} res
 * @param {number} statusCode
 * @param {string} message
 * @param {any} data
 */

export const sendSuccessRes = (
  res,
  statusCode = 200,
  message = "Request Sucessfull",
  data = {},
) => {
  res.status(statusCode).json({
    status: "Success",
    message,
    data,
  });
};

/**
 * @param {import('express').Response} res
 * @param {number} statusCode
 * @param {string} message
 * @param {any} data
 */
export const sendErrorRes = (
  res,
  statusCode = 500,
  error,
  message = "Internal Server Error",
) => {
  res.status(statusCode).json({
    status: "Error",
    message,
    error,
  });
};

/**
 * @param {import('express').Response} res
 * @param {number} statusCode
 * @param {string} message
 * @param {any} data
 */
export const sendValidationRes = (
  res,
  errors,
  message = "Validation Error",
) => {
  res.status(400).json({
    status: "Error",
    message,
    errors,
  });
};

/**
 *
 * @param {import('express').Response} res
 * @param {any} data
 * @param {any} pagination
 * @param {string} message
 */
export const sendPaginatedResponse = (
  res,
  data,
  pagination,
  message = "Success",
) => {
  res.status(200).json({
    status: "success",
    message,
    data,
    pagination,
  });
};
