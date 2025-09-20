const NodeCache = require('node-cache');
const Page = require('../models/Page');
const logger = require('../config/logger');
const { AppError } = require('../middleware/errorHandler');

class LinkAnalysisService {
  constructor() {
    // Cache with 5 minute TTL
    this.cache = new NodeCache({ stdTTL: parseInt(process.env.CACHE_TTL) || 300 });
  }

  async getIncomingLinks(url, useCache = true) {
    try {
      const cacheKey = `incoming_${url}`;
      
      if (useCache) {
        const cached = this.cache.get(cacheKey);
        if (cached) {
          logger.info(`Cache hit for incoming links: ${url}`);
          return cached;
        }
      }

      logger.info(`Finding pages linking to: ${url}`);
      
      const pages = await Page.find({
        incomingLinks: url,
        crawlStatus: 'completed'
      })
      .select('url title domain createdAt')
      .sort({ createdAt: -1 })
      .lean();

      const result = {
        targetUrl: url,
        incomingLinksCount: pages.length,
        incomingLinks: pages
      };

      if (useCache) {
        this.cache.set(cacheKey, result);
      }

      return result;
    } catch (error) {
      logger.error('Error finding incoming links:', error);
      throw new AppError(`Failed to find incoming links: ${error.message}`, 500);
    }
  }

  async getOutgoingLinks(url, useCache = true) {
    try {
      const cacheKey = `outgoing_${url}`;
      
      if (useCache) {
        const cached = this.cache.get(cacheKey);
        if (cached) {
          logger.info(`Cache hit for outgoing links: ${url}`);
          return cached;
        }
      }

      logger.info(`Finding outgoing links from: ${url}`);
      
      const page = await Page.findOne({
        url,
        crawlStatus: 'completed'
      })
      .select('url title outgoingLinks')
      .lean();

      if (!page) {
        throw new AppError('Page not found or not crawled yet', 404);
      }

      const internalLinks = page.outgoingLinks.filter(link => link.type === 'internal');
      const externalLinks = page.outgoingLinks.filter(link => link.type === 'external');

      const result = {
        sourceUrl: url,
        title: page.title,
        totalLinks: page.outgoingLinks.length,
        internalLinksCount: internalLinks.length,
        externalLinksCount: externalLinks.length,
        internalLinks,
        externalLinks
      };

      if (useCache) {
        this.cache.set(cacheKey, result);
      }

      return result;
    } catch (error) {
      logger.error('Error finding outgoing links:', error);
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(`Failed to find outgoing links: ${error.message}`, 500);
    }
  }

  async getTopLinkedPages(limit = 10, useCache = true) {
    try {
      const cacheKey = `top_linked_${limit}`;
      
      if (useCache) {
        const cached = this.cache.get(cacheKey);
        if (cached) {
          logger.info(`Cache hit for top linked pages (limit: ${limit})`);
          return cached;
        }
      }

      logger.info(`Finding top ${limit} most linked pages`);
      
      const pages = await Page.find({
        crawlStatus: 'completed',
        incomingLinksCount: { $gt: 0 }
      })
      .select('url title domain incomingLinksCount lastCrawled')
      .sort({ incomingLinksCount: -1, title: 1 })
      .limit(limit)
      .lean();

      const result = {
        limit,
        totalFound: pages.length,
        pages
      };

      if (useCache) {
        this.cache.set(cacheKey, result);
      }

      return result;
    } catch (error) {
      logger.error('Error finding top linked pages:', error);
      throw new AppError(`Failed to find top linked pages: ${error.message}`, 500);
    }
  }

  async getLinkStatistics() {
    try {
      const cacheKey = 'link_statistics';
      const cached = this.cache.get(cacheKey);
      
      if (cached) {
        logger.info('Cache hit for link statistics');
        return cached;
      }

      logger.info('Calculating link statistics');
      
      const stats = await Page.aggregate([
        { $match: { crawlStatus: 'completed' } },
        {
          $group: {
            _id: null,
            totalPages: { $sum: 1 },
            totalIncomingLinks: { $sum: '$incomingLinksCount' },
            totalOutgoingLinks: { $sum: { $size: '$outgoingLinks' } },
            averageIncomingLinks: { $avg: '$incomingLinksCount' },
            averageOutgoingLinks: { $avg: { $size: '$outgoingLinks' } },
            maxIncomingLinks: { $max: '$incomingLinksCount' },
            maxOutgoingLinks: { $max: { $size: '$outgoingLinks' } }
          }
        }
      ]);

      const result = stats[0] || {
        totalPages: 0,
        totalIncomingLinks: 0,
        totalOutgoingLinks: 0,
        averageIncomingLinks: 0,
        averageOutgoingLinks: 0,
        maxIncomingLinks: 0,
        maxOutgoingLinks: 0
      };

      this.cache.set(cacheKey, result);
      return result;
    } catch (error) {
      logger.error('Error calculating link statistics:', error);
      throw new AppError(`Failed to calculate statistics: ${error.message}`, 500);
    }
  }

  clearCache() {
    this.cache.flushAll();
    logger.info('Link analysis cache cleared');
  }
}

module.exports = LinkAnalysisService;