const { body, param, query, validationResult } = require('express-validator');
const { AppError } = require('../middleware/errorHandler');

const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const errorMessages = errors.array().map(error => ({
      field: error.path,
      message: error.msg,
      value: error.value
    }));
    
    return next(new AppError(`Validation failed: ${errorMessages.map(e => e.message).join(', ')}`, 400));
  }
  next();
};

const validateUrl = [
  body('url')
    .isURL({ require_protocol: true })
    .withMessage('Please provide a valid URL with protocol (http/https)')
    .trim(),
  handleValidationErrors
];

const validateTopLinkedRequest = [
  body('n')
    .isInt({ min: 1, max: 100 })
    .withMessage('Parameter n must be an integer between 1 and 100')
    .toInt(),
  handleValidationErrors
];

const validatePagination = [
  query('page')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Page must be a positive integer')
    .toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be an integer between 1 and 100')
    .toInt(),
  handleValidationErrors
];

module.exports = {
  validateUrl,
  validateTopLinkedRequest,
  validatePagination,
  handleValidationErrors
};