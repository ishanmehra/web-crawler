require('dotenv').config();
const express = require('express');
const connectDB = require('./config/database');
const logger = require('./config/logger');
const { globalErrorHandler } = require('./middleware/errorHandler');
const { generalLimiter, securityMiddleware, requestLogger } = require('./middleware/security');

// Import routes
const linksRoutes = require('./routes/links');
const crawlerRoutes = require('./routes/crawler');

const app = express();

// Trust proxy for rate limiting
app.set('trust proxy', 1);

// Security middleware
app.use(securityMiddleware);

// Request logging
app.use(requestLogger);

// Rate limiting
app.use(generalLimiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Connect to MongoDB
connectDB();

// API Routes
app.use('/api/links', linksRoutes);
app.use('/api/crawler', crawlerRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'success',
    message: 'Edzy.ai Crawler Backend is healthy',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0'
  });
});

// Root endpoint
app.get('/', (req, res) => {
  res.status(200).json({
    status: 'success',
    message: 'Edzy.ai Crawler Backend API',
    version: '1.0.0',
    endpoints: {
      'POST /api/links/incoming': 'Get pages linking to a URL',
      'POST /api/links/outgoing': 'Get pages a URL links to',
      'POST /api/links/top-linked': 'Get top N most linked pages',
      'GET /api/links/statistics': 'Get link statistics',
      'POST /api/crawler/crawl-page': 'Crawl a single page',
      'POST /api/crawler/crawl-all': 'Crawl all pages from sitemap',
      'GET /api/crawler/status': 'Get crawler status'
    }
  });
});

// Handle 404
app.all('*', (req, res) => {
  res.status(404).json({
    status: 'error',
    message: `Route ${req.originalUrl} not found`
  });
});

// Global error handler
app.use(globalErrorHandler);

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  logger.info(`Server running on port ${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received. Shutting down gracefully');
  server.close(() => {
    logger.info('Process terminated');
  });
});

process.on('unhandledRejection', (err) => {
  logger.error('Unhandled Promise Rejection:', err);
  server.close(() => {
    process.exit(1);
  });
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err);
  process.exit(1);
});

module.exports = app;
