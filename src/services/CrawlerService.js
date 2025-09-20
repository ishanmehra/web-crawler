const axios = require('axios');
const cheerio = require('cheerio');
const logger = require('../config/logger');
const Page = require('../models/Page');
const SitemapService = require('./SitemapService');
const { AppError } = require('../middleware/errorHandler');

class CrawlerService {
  constructor() {
    this.sitemapService = new SitemapService();
    // AGGRESSIVE PERFORMANCE SETTINGS
    this.concurrentRequests = parseInt(process.env.CONCURRENT_REQUESTS) || 50; // Increased from 15 to 50
    this.requestTimeout = parseInt(process.env.REQUEST_TIMEOUT) || 8000; // Reduced from 15s to 8s
    this.retryAttempts = parseInt(process.env.RETRY_ATTEMPTS) || 1; // Reduced from 2 to 1
    this.delay = parseInt(process.env.BATCH_DELAY) || 100; // Reduced from 500ms to 100ms
    this.fastMode = process.env.FAST_MODE === 'true' || true; // Enable fast mode by default
  }

  async crawlPage(url, forceRecrawl = false) {
    const startTime = Date.now();
    
    try {
      // Quick check without excessive logging for performance
      if (!forceRecrawl) {
        const existingPage = await Page.findOne({ url, crawlStatus: 'completed' }).lean();
        if (existingPage) {
          return existingPage;
        }
      }
      
      // BULK UPDATE - Mark as crawling (faster than individual updates)
      await Page.updateOne(
        { url },
        { crawlStatus: 'crawling', lastCrawled: new Date() },
        { upsert: true }
      );

      // OPTIMIZED HTTP REQUEST
      const response = await axios.get(url, {
        timeout: this.requestTimeout,
        headers: {
          'User-Agent': 'Edzy-Crawler/1.0',
          'Accept': 'text/html',
          'Accept-Encoding': 'gzip, deflate', // Enable compression
          'Connection': 'keep-alive' // Reuse connections
        },
        maxRedirects: 3, // Limit redirects
        validateStatus: (status) => status < 400 // Accept any non-error status
      });

      const responseTime = Date.now() - startTime;
      
      // FAST HTML PARSING - Only extract what we need
      const $ = cheerio.load(response.data, {
        xmlMode: false,
        decodeEntities: false, // Faster parsing
        lowerCaseAttributeNames: false // Faster parsing
      });
      
      // OPTIMIZED EXTRACTION - Minimal DOM traversal
      const title = $('title').first().text().trim().substring(0, 200) || '';
      const description = $('meta[name="description"]').first().attr('content')?.substring(0, 500) || '';
      
      // FAST LINK EXTRACTION
      const links = this.fastExtractLinks($, url);
      
      // BULK UPDATE - Single database operation
      const pageData = {
        url,
        title,
        description,
        outgoingLinks: links,
        crawlStatus: 'completed',
        statusCode: response.status,
        responseTime,
        lastCrawled: new Date()
      };

      const page = await Page.findOneAndUpdate(
        { url },
        pageData,
        { upsert: true, new: false, lean: true } // Don't return the document for speed
      );

      // ASYNC INCOMING LINKS UPDATE - Don't wait for it
      setImmediate(() => this.updateIncomingLinksAsync(url, links));

      if (!this.fastMode) {
        logger.info(`Successfully crawled: ${url} (${responseTime}ms)`);
      }
      
      return page;

    } catch (error) {
      const responseTime = Date.now() - startTime;
      
      // FAST ERROR UPDATE
      await Page.updateOne(
        { url },
        {
          crawlStatus: 'failed',
          crawlError: error.message?.substring(0, 500) || 'Unknown error',
          responseTime,
          statusCode: error.response?.status || 0,
          lastCrawled: new Date()
        },
        { upsert: true }
      );

      // Don't throw in fast mode - just log and continue
      if (this.fastMode) {
        logger.warn(`Failed to crawl ${url}: ${error.message}`);
        return null;
      }
      
      throw new AppError(`Failed to crawl ${url}: ${error.message}`, 500);
    }
  }

  // FAST LINK EXTRACTION - Optimized for speed
  fastExtractLinks($, baseUrl) {
    const links = [];
    const seenUrls = new Set();
    
    // Only check href attributes, minimal processing
    $('a[href]').each((_, element) => {
      const href = $(element).attr('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
        return;
      }
      
      try {
        const normalizedUrl = this.sitemapService.normalizeUrl(href, baseUrl);
        if (normalizedUrl && !seenUrls.has(normalizedUrl)) {
          seenUrls.add(normalizedUrl);
          
          const linkType = this.sitemapService.isInternalUrl(normalizedUrl) ? 'internal' : 'external';
          links.push({
            url: normalizedUrl,
            type: linkType,
            anchor: $(element).text().trim().substring(0, 100) || '' // Limit anchor text
          });
        }
      } catch (error) {
        // Skip invalid URLs silently in fast mode
      }
    });
    
    return links;
  }

  extractLinks($, baseUrl) {
    return this.fastExtractLinks($, baseUrl);
  }

  // ASYNC INCOMING LINKS UPDATE - Non-blocking
  async updateIncomingLinksAsync(sourceUrl, links) {
    try {
      const internalLinks = links.filter(link => link.type === 'internal');
      if (!internalLinks || internalLinks.length === 0) return;
      
      // BULK OPERATION - Update all at once
      const bulkOps = internalLinks.map(link => {
        const url = new URL(link.url);
        const domain = url.hostname;
        
        return {
          updateOne: {
            filter: { url: link.url },
            update: {
              $addToSet: { incomingLinks: sourceUrl },
              $setOnInsert: { 
                domain: domain,
                crawlStatus: 'pending',
                outgoingLinks: [],
                incomingLinksCount: 0
              }
            },
            upsert: true
          }
        };
      });
      
      if (bulkOps.length > 0) {
        await Page.bulkWrite(bulkOps, { ordered: false }); // Faster unordered
        
        // Update incoming links count in bulk
        const countUpdates = internalLinks.map(link => ({
          updateOne: {
            filter: { url: link.url },
            update: [
              { $set: { incomingLinksCount: { $size: "$incomingLinks" } } }
            ]
          }
        }));
        
        if (countUpdates.length > 0) {
          await Page.bulkWrite(countUpdates, { ordered: false });
        }
      }
    } catch (error) {
      logger.warn(`Failed to update incoming links for ${sourceUrl}: ${error.message}`);
    }
  }

  async crawlAllPages(forceRecrawl = false) {
    try {
      const startTime = Date.now();
      logger.info('Starting full site crawl');
      
      const urls = await this.sitemapService.fetchSitemap();
      const totalPages = urls.length;
      let completedPages = 0;
      let failedPages = 0;
      let skippedPages = 0;

      logger.info(`Total pages to crawl: ${totalPages}`);
      logger.info(`🚀 Crawler Config: ${this.concurrentRequests} concurrent requests | ${this.delay}ms delay | ${this.requestTimeout}ms timeout`);

      // If not forcing recrawl, filter out already completed pages
      let urlsToProcess = urls;
      if (!forceRecrawl) {
        const completedUrls = await Page.find({ 
          url: { $in: urls }, 
          crawlStatus: 'completed' 
        }).distinct('url');
        
        urlsToProcess = urls.filter(url => !completedUrls.includes(url));
        skippedPages = urls.length - urlsToProcess.length;
        
        logger.info(`Skipping ${skippedPages} already completed pages. Processing ${urlsToProcess.length} remaining pages.`);
      }

      // Process URLs in batches with aggressive concurrency
      for (let i = 0; i < urlsToProcess.length; i += this.concurrentRequests) {
        const batchStartTime = Date.now();
        const batch = urlsToProcess.slice(i, i + this.concurrentRequests);
        
        const promises = batch.map(async (url) => {
          try {
            const result = await this.crawlPage(url, forceRecrawl);
            if (result || result === null) { // null means failed but handled in fast mode
              completedPages++;
            } else {
              failedPages++;
            }
          } catch (error) {
            failedPages++;
            if (!this.fastMode) {
              logger.error(`Failed to crawl ${url}:`, error);
            }
          }
        });

        await Promise.allSettled(promises);
        
        // OPTIMIZED PROGRESS REPORTING
        const batchTime = Math.round((Date.now() - batchStartTime) / 1000);
        const totalProcessed = completedPages + failedPages;
        const currentBatchNumber = Math.floor(i / this.concurrentRequests) + 1;
        const totalBatches = Math.ceil(urlsToProcess.length / this.concurrentRequests);
        const pagesLeft = urlsToProcess.length - totalProcessed;
        const batchesLeft = totalBatches - currentBatchNumber;
        const rate = totalProcessed / ((Date.now() - startTime) / 1000);
        const eta = pagesLeft > 0 ? Math.round(pagesLeft / rate / 60) : 0;
        
        // FAST MODE - Less verbose logging
        if (this.fastMode && currentBatchNumber % 5 === 0) {
          logger.info(`🚀 FAST CRAWL - Batch ${currentBatchNumber}/${totalBatches} | Rate: ${rate.toFixed(1)} pages/s | ETA: ${eta}min | Remaining: ${pagesLeft}`);
        } else if (!this.fastMode) {
          logger.info(`⚡ Batch ${currentBatchNumber}/${totalBatches} completed in ${batchTime}s | Processed: ${totalProcessed} | 📄 Pages left: ${pagesLeft} | 📦 Batches left: ${batchesLeft}`);
        }
        
        // MINIMAL DELAY - Fast processing
        if (i + this.concurrentRequests < urlsToProcess.length) {
          await this.sleep(this.delay);
        }

        // REDUCED PROGRESS REPORTING - Every 100 pages in fast mode, 50 in normal
        const reportInterval = this.fastMode ? 100 : 50;
        if (totalProcessed % reportInterval === 0 || i + this.concurrentRequests >= urlsToProcess.length) {
          const percentage = (totalProcessed / urlsToProcess.length * 100).toFixed(1);
          
          logger.info(`📊 PROGRESS: ${totalProcessed}/${urlsToProcess.length} (${percentage}%) | ✅ Success: ${completedPages} | ❌ Failed: ${failedPages} | ⏭️ Skipped: ${skippedPages} | ⏱️ ETA: ${eta}min | � Rate: ${rate.toFixed(1)} pages/s`);
        }
      }

      const totalTime = Math.round((Date.now() - startTime) / 1000);
      const avgTimePerPage = totalProcessed > 0 ? (totalTime / totalProcessed).toFixed(2) : 0;
      
      logger.info(`🎉 CRAWL COMPLETED! | ✅ Success: ${completedPages} | ❌ Failed: ${failedPages} | ⏭️ Skipped: ${skippedPages} | ⏱️ Total time: ${totalTime}s | 📈 Avg per page: ${avgTimePerPage}s`);
      
      return {
        totalPages,
        completedPages,
        failedPages,
        skippedPages,
        totalTimeSeconds: totalTime,
        averageTimePerPage: parseFloat(avgTimePerPage)
      };
    } catch (error) {
      logger.error('Error during full site crawl:', error);
      throw new AppError(`Crawl failed: ${error.message}`, 500);
    }
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = CrawlerService;