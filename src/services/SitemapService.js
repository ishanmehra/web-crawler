const axios = require('axios');
const cheerio = require('cheerio');
const logger = require('../config/logger');
const { AppError } = require('../middleware/errorHandler');

class SitemapService {
  constructor() {
    this.baseUrl = 'https://www.edzy.ai';
    this.sitemapUrl = 'https://www.edzy.ai/sitemap.xml';
  }

  async fetchSitemap() {
    try {
      logger.info('Fetching sitemap from:', this.sitemapUrl);
      
      const response = await axios.get(this.sitemapUrl, {
        timeout: parseInt(process.env.REQUEST_TIMEOUT) || 30000,
        headers: {
          'User-Agent': 'Edzy-Crawler/1.0'
        }
      });

      const $ = cheerio.load(response.data, { xmlMode: true });
      const urls = [];

      $('url loc').each((index, element) => {
        const url = $(element).text().trim();
        if (url) {
          urls.push(url);
        }
      });

      logger.info(`Found ${urls.length} URLs in sitemap`);
      return urls;
    } catch (error) {
      logger.error('Error fetching sitemap:', error);
      throw new AppError(`Failed to fetch sitemap: ${error.message}`, 500);
    }
  }

  isInternalUrl(url, baseUrl = this.baseUrl) {
    try {
      const urlObj = new URL(url);
      const baseUrlObj = new URL(baseUrl);
      return urlObj.hostname === baseUrlObj.hostname;
    } catch (error) {
      return false;
    }
  }

  normalizeUrl(url, baseUrl = this.baseUrl) {
    try {
      if (url.startsWith('//')) {
        url = 'https:' + url;
      } else if (url.startsWith('/')) {
        url = baseUrl + url;
      } else if (!url.startsWith('http')) {
        url = baseUrl + '/' + url;
      }
      
      // Remove fragments and normalize
      const urlObj = new URL(url);
      urlObj.hash = '';
      return urlObj.toString();
    } catch (error) {
      return null;
    }
  }
}

module.exports = SitemapService;