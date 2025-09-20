const axios = require('axios');
const cheerio = require('cheerio');
const logger = require('../config/logger');
const Page = require('../models/Page');
const SitemapService = require('./SitemapService');
const { AppError } = require('../middleware/errorHandler');

class CrawlerService {
  constructor() {
    this.sitemapService = new SitemapService();
    this.concurrentRequests = parseInt(process.env.CONCURRENT_REQUESTS) || 15; // Increased from 5
    this.requestTimeout = parseInt(process.env.REQUEST_TIMEOUT) || 15000; // Reduced from 30s
    this.retryAttempts = parseInt(process.env.RETRY_ATTEMPTS) || 2; // Reduced from 3
    this.delay = 500; // Reduced from 1000ms to 500ms
  }

  async crawlPage(url, forceRecrawl = false) {
    const startTime = Date.now();
    
    try {
      logger.info(`Crawling page: ${url}`);
      
      // Check if page is already completed (unless forced)
      if (!forceRecrawl) {
        const existingPage = await Page.findOne({ url, crawlStatus: 'completed' });
        if (existingPage) {
          logger.info(`Skipping already crawled page: ${url}`);
          return existingPage;
        }
      }
      
      // Update page status to crawling
      await Page.findOneAndUpdate(
        { url },
        { crawlStatus: 'crawling', lastCrawled: new Date() },
        { upsert: true, new: true }
      );

      const response = await axios.get(url, {
        timeout: this.requestTimeout,
        headers: {
          'User-Agent': 'Edzy-Crawler/1.0 (+https://edzy.ai/bot)'
        }
      });

      const responseTime = Date.now() - startTime;
      const $ = cheerio.load(response.data);
      
      // Extract page metadata
      const title = $('title').text().trim() || '';
      const description = $('meta[name="description"]').attr('content') || '';
      
      // Extract all links
      const links = this.extractLinks($, url);
      
      // Prepare page data (don't store HTML for faster processing)
      const pageData = {
        url,
        title,
        description,
        // html: response.data, // Commented out for faster crawling
        outgoingLinks: links,
        crawlStatus: 'completed',
        statusCode: response.status,
        responseTime,
        lastCrawled: new Date()
      };

      // Save page data
      const page = await Page.findOneAndUpdate(
        { url },
        pageData,
        { upsert: true, new: true }
      );

      // Update incoming links for all linked pages
      await this.updateIncomingLinks(url, links);

      logger.info(`Successfully crawled: ${url} (${responseTime}ms)`);
      return page;

    } catch (error) {
      const responseTime = Date.now() - startTime;
      logger.error(`Error crawling ${url}:`, error);
      
      // Update page with error status
      await Page.findOneAndUpdate(
        { url },
        {
          crawlStatus: 'failed',
          crawlError: error.message,
          responseTime,
          statusCode: error.response?.status || 0,
          lastCrawled: new Date()
        },
        { upsert: true }
      );

      throw new AppError(`Failed to crawl ${url}: ${error.message}`, 500);
    }
  }

  extractLinks($, baseUrl) {
    const links = [];
    const seenUrls = new Set();

    $('a[href]').each((index, element) => {
      const href = $(element).attr('href');
      const anchor = $(element).text().trim();
      
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
        return;
      }

      const normalizedUrl = this.sitemapService.normalizeUrl(href, baseUrl);
      
      if (normalizedUrl && !seenUrls.has(normalizedUrl)) {
        seenUrls.add(normalizedUrl);
        
        const linkType = this.sitemapService.isInternalUrl(normalizedUrl) ? 'internal' : 'external';
        
        links.push({
          url: normalizedUrl,
          type: linkType,
          anchor: anchor.substring(0, 500) // Limit anchor text length
        });
      }
    });

    return links;
  }

  async updateIncomingLinks(sourceUrl, outgoingLinks) {
    try {
      const internalLinks = outgoingLinks.filter(link => link.type === 'internal');
      
      for (const link of internalLinks) {
        // Extract domain from URL for upsert case
        const url = new URL(link.url);
        const domain = url.hostname;
        
        await Page.findOneAndUpdate(
          { url: link.url },
          { 
            $addToSet: { incomingLinks: sourceUrl },
            $setOnInsert: { 
              domain: domain,
              crawlStatus: 'pending',
              outgoingLinks: [],
              incomingLinksCount: 0
            }
          },
          { upsert: true }
        );
      }

      // Update incoming links count for all affected pages in a separate operation
      for (const link of internalLinks) {
        try {
          const page = await Page.findOne({ url: link.url });
          if (page) {
            await Page.findOneAndUpdate(
              { url: link.url },
              { incomingLinksCount: page.incomingLinks.length }
            );
          }
        } catch (updateError) {
          logger.warn(`Failed to update incoming links count for ${link.url}:`, updateError.message);
        }
      }
    } catch (error) {
      logger.error('Error updating incoming links:', error);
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

      // Process URLs in batches to avoid overwhelming the server
      for (let i = 0; i < urlsToProcess.length; i += this.concurrentRequests) {
        const batchStartTime = Date.now();
        const batch = urlsToProcess.slice(i, i + this.concurrentRequests);
        
        const promises = batch.map(async (url) => {
          try {
            await this.crawlPage(url, forceRecrawl);
            completedPages++;
          } catch (error) {
            failedPages++;
            logger.error(`Failed to crawl ${url}:`, error);
          }
        });

        await Promise.allSettled(promises);
        
        // Progress reporting after each batch completion
        const batchTime = Math.round((Date.now() - batchStartTime) / 1000);
        const totalProcessed = completedPages + failedPages;
        const currentBatchNumber = Math.floor(i / this.concurrentRequests) + 1;
        const totalBatches = Math.ceil(urlsToProcess.length / this.concurrentRequests);
        const pagesLeft = urlsToProcess.length - totalProcessed;
        const batchesLeft = totalBatches - currentBatchNumber;
        
        // Log batch completion with remaining pages and timing
        logger.info(`⚡ Batch ${currentBatchNumber}/${totalBatches} completed in ${batchTime}s | Processed: ${totalProcessed} | 📄 Pages left: ${pagesLeft} | 📦 Batches left: ${batchesLeft}`);
        
        // Add delay between batches (reduced)
        if (i + this.concurrentRequests < urlsToProcess.length) {
          await this.sleep(this.delay);
        }

        // Detailed progress reporting every 50 pages or at completion
        if (totalProcessed % 50 === 0 || i + this.concurrentRequests >= urlsToProcess.length) {
          const percentage = (totalProcessed / urlsToProcess.length * 100).toFixed(1);
          const avgTime = urlsToProcess.length > 0 ? (Date.now() - startTime) / totalProcessed : 0;
          const eta = Math.round(pagesLeft * avgTime / 1000 / 60);
          
          logger.info(`📊 PROGRESS REPORT: ${totalProcessed}/${urlsToProcess.length} (${percentage}%) | ✅ Success: ${completedPages} | ❌ Failed: ${failedPages} | ⏭️ Skipped: ${skippedPages} | ⏱️ ETA: ${eta} minutes | 📄 Pages remaining: ${pagesLeft}`);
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