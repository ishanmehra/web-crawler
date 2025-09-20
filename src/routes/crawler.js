const express = require('express');
const CrawlerService = require('../services/CrawlerService');
const { validateUrl } = require('../middleware/validation');
const { catchAsync } = require('../middleware/errorHandler');
const { crawlerLimiter } = require('../middleware/security');
const logger = require('../config/logger');

const router = express.Router();
const crawlerService = new CrawlerService();

/**
 * @route POST /api/crawler/crawl-page
 * @desc Crawl a single page
 * @body { url: string, forceRecrawl?: boolean }
 * @response { page data }
 */
router.post('/crawl-page', crawlerLimiter, validateUrl, catchAsync(async (req, res) => {
  const { url, forceRecrawl = false } = req.body;
  
  logger.info(`Manual crawl request for: ${url} (forceRecrawl: ${forceRecrawl})`);
  const page = await crawlerService.crawlPage(url, forceRecrawl);
  
  res.status(200).json({
    status: 'success',
    data: {
      page: {
        url: page.url,
        title: page.title,
        domain: page.domain,
        outgoingLinksCount: page.outgoingLinks.length,
        incomingLinksCount: page.incomingLinksCount,
        crawlStatus: page.crawlStatus,
        lastCrawled: page.lastCrawled,
        responseTime: page.responseTime
      }
    }
  });
}));

/**
 * @route POST /api/crawler/crawl-all
 * @desc Crawl all pages from sitemap
 * @body { forceRecrawl?: boolean }
 * @response { crawl statistics }
 */
router.post('/crawl-all', crawlerLimiter, catchAsync(async (req, res) => {
  const { forceRecrawl = false } = req.body;
  
  logger.info(`Full site crawl request initiated (forceRecrawl: ${forceRecrawl})`);
  
  // Start crawl in background (don't wait for completion)
  crawlerService.crawlAllPages(forceRecrawl)
    .then(result => {
      logger.info('Full site crawl completed:', result);
    })
    .catch(error => {
      logger.error('Full site crawl failed:', error);
    });
  
  res.status(202).json({
    status: 'success',
    message: forceRecrawl 
      ? 'Full site crawl initiated with force recrawl. Check logs for progress.'
      : 'Smart crawl initiated (skipping completed pages). Check logs for progress.',
    data: {
      initiated: new Date().toISOString(),
      forceRecrawl
    }
  });
}));

/**
 * @route GET /api/crawler/status
 * @desc Get crawler status and statistics
 * @response { crawl status and stats }
 */
router.get('/status', catchAsync(async (req, res) => {
  const Page = require('../models/Page');
  
  const stats = await Page.aggregate([
    {
      $group: {
        _id: '$crawlStatus',
        count: { $sum: 1 }
      }
    }
  ]);
  
  const statusCounts = {};
  stats.forEach(stat => {
    statusCounts[stat._id] = stat.count;
  });
  
  const totalPages = await Page.countDocuments();
  const lastCrawled = await Page.findOne({}, {}, { sort: { lastCrawled: -1 } });
  
  res.status(200).json({
    status: 'success',
    data: {
      totalPages,
      statusCounts,
      lastCrawledAt: lastCrawled?.lastCrawled || null
    }
  });
}));

module.exports = router;