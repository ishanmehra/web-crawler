const express = require('express');
const LinkAnalysisService = require('../services/LinkAnalysisService');
const { validateUrl, validateTopLinkedRequest } = require('../middleware/validation');
const { catchAsync } = require('../middleware/errorHandler');
const { crawlerLimiter } = require('../middleware/security');

const router = express.Router();
const linkAnalysisService = new LinkAnalysisService();

/**
 * @route POST /api/links/incoming
 * @desc Get all pages linking to a specific URL
 * @body { url: string }
 * @response { targetUrl, incomingLinksCount, incomingLinks }
 */
router.post('/incoming', validateUrl, catchAsync(async (req, res) => {
  const { url } = req.body;
  
  const result = await linkAnalysisService.getIncomingLinks(url);
  
  res.status(200).json({
    status: 'success',
    data: result
  });
}));

/**
 * @route POST /api/links/outgoing
 * @desc Get all pages a specific URL links out to
 * @body { url: string }
 * @response { sourceUrl, title, totalLinks, internalLinks, externalLinks }
 */
router.post('/outgoing', validateUrl, catchAsync(async (req, res) => {
  const { url } = req.body;
  
  const result = await linkAnalysisService.getOutgoingLinks(url);
  
  res.status(200).json({
    status: 'success',
    data: result
  });
}));

/**
 * @route POST /api/links/top-linked
 * @desc Get top N most linked-into pages
 * @body { n: number }
 * @response { limit, totalFound, pages }
 */
router.post('/top-linked', validateTopLinkedRequest, catchAsync(async (req, res) => {
  const { n } = req.body;
  
  const result = await linkAnalysisService.getTopLinkedPages(n);
  
  res.status(200).json({
    status: 'success',
    data: result
  });
}));

/**
 * @route GET /api/links/statistics
 * @desc Get overall link statistics
 * @response { totalPages, totalIncomingLinks, totalOutgoingLinks, averages, etc. }
 */
router.get('/statistics', catchAsync(async (req, res) => {
  const result = await linkAnalysisService.getLinkStatistics();
  
  res.status(200).json({
    status: 'success',
    data: result
  });
}));

/**
 * @route DELETE /api/links/cache
 * @desc Clear the link analysis cache
 * @response { message }
 */
router.delete('/cache', catchAsync(async (req, res) => {
  linkAnalysisService.clearCache();
  
  res.status(200).json({
    status: 'success',
    message: 'Cache cleared successfully'
  });
}));

module.exports = router;