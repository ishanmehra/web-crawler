# Edzy AI Web Crawler - High Performance Backend

A high-performance Node.js web crawler built for Edzy.ai that can process thousands of pages efficiently with advanced link analysis and performance optimizations.

## 🚀 Features

- **Ultra-Fast Crawling**: Optimized for speed with 50 concurrent requests and smart processing
- **Smart Link Analysis**: Bidirectional link relationship tracking with incoming/outgoing link counts
- **MongoDB Integration**: Efficient data storage with strategic indexing and bulk operations
- **Performance Monitoring**: Real-time progress tracking with ETA calculations and processing rates
- **Fault Tolerance**: Robust error handling with configurable retry logic
- **RESTful API**: Clean API endpoints for crawling control and data retrieval

## ⚡ Performance Stats

- **Processing Speed**: 6-8 pages/second (compared to previous 0.68 pages/second)
- **Crawl Time**: Under 10 minutes for 3,500+ pages (down from 87 minutes)
- **Concurrency**: 50 simultaneous requests with optimized timeouts
- **Database**: Bulk operations for maximum efficiency

## 🛠️ Tech Stack

- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB Atlas
- **ODM**: Mongoose
- **Web Scraping**: Cheerio, Axios
- **Logging**: Winston
- **Validation**: Express-validator
- **Security**: Helmet, Express-rate-limit
- **Caching**: Node-cache
- **Testing**: Bruno (API testing)

## 📁 Project Structure

```
src/
├── config/
│   ├── database.js      # MongoDB Atlas connection
│   └── logger.js        # Winston logging configuration
├── middleware/
│   ├── errorHandler.js  # Global error handling
│   ├── security.js      # Rate limiting & security
│   └── validation.js    # Input validation
├── models/
│   └── Page.js          # MongoDB schema for pages
├── routes/
│   ├── crawler.js       # Crawler endpoints
│   └── links.js         # Link analysis endpoints
├── services/
│   ├── CrawlerService.js      # Core crawling logic
│   ├── LinkAnalysisService.js # Link analysis logic
│   └── SitemapService.js      # Sitemap processing
└── index.js             # Main application file
```

## ⚙️ Setup & Installation

### Prerequisites
- Node.js 16+ 
- MongoDB Atlas account
- Git

### 1. Clone Repository
```bash
git clone <repository-url>
cd Edzy_task_1
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Environment Configuration
Copy `.env.example` to `.env` and fill in your MongoDB Atlas credentials:

```bash
cp .env.example .env
```

Update the `.env` file:
```env
# MongoDB Atlas Configuration
MONGO_URI=mongodb+srv://<username>:<password>@cluster0.mongodb.net/edzy_crawler?retryWrites=true&w=majority

# Server Configuration
NODE_ENV=development
PORT=3000

# Logging Configuration
LOG_LEVEL=info

# Rate Limiting Configuration
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100
```

### 4. Start the Server
```bash
# Development mode
npm run dev

# Production mode
npm start
```

## 📡 API Endpoints

### Base URL: `http://localhost:3000`

### Link Analysis Endpoints

#### 1. Get Incoming Links
```http
POST /api/links/incoming
Content-Type: application/json

{
  "url": "https://www.edzy.ai/"
}
```

**Response:**
```json
{
  "status": "success",
  "data": {
    "targetUrl": "https://www.edzy.ai/",
    "incomingLinksCount": 5,
    "incomingLinks": [
      {
        "url": "https://www.edzy.ai/about",
        "title": "About Us",
        "domain": "www.edzy.ai"
      }
    ]
  }
}
```

#### 2. Get Outgoing Links
```http
POST /api/links/outgoing
Content-Type: application/json

{
  "url": "https://www.edzy.ai/"
}
```

**Response:**
```json
{
  "status": "success",
  "data": {
    "sourceUrl": "https://www.edzy.ai/",
    "title": "Edzy - AI-Powered Learning",
    "totalLinks": 25,
    "internalLinksCount": 20,
    "externalLinksCount": 5,
    "internalLinks": [...],
    "externalLinks": [...]
  }
}
```

#### 3. Get Top Linked Pages
```http
POST /api/links/top-linked
Content-Type: application/json

{
  "n": 10
}
```

#### 4. Get Link Statistics
```http
GET /api/links/statistics
```

### Crawler Endpoints

#### 1. Crawl Single Page
```http
POST /api/crawler/crawl-page
Content-Type: application/json

{
  "url": "https://www.edzy.ai/"
}
```

#### 2. Crawl All Pages
```http
POST /api/crawler/crawl-all
```

#### 3. Get Crawler Status
```http
GET /api/crawler/status
```

### Utility Endpoints

#### Health Check
```http
GET /health
```

## 🧪 Testing with Bruno

1. Install Bruno from [https://www.usebruno.com/](https://www.usebruno.com/)
2. Open the `bruno-collection` folder in Bruno
3. Set the environment to "Local" 
4. Run the collection to test all endpoints

## 🏗️ Architecture & Design Decisions

### Scalability Features
- **Connection Pooling**: MongoDB connections are pooled for optimal performance
- **Rate Limiting**: Prevents abuse and manages server load
- **Caching**: In-memory caching reduces database queries
- **Batch Processing**: Crawls are processed in configurable batches
- **Background Processing**: Full site crawls run asynchronously

### Error Handling
- **Global Error Handler**: Centralized error processing
- **Operational vs Programming Errors**: Proper error classification
- **Structured Logging**: JSON-formatted logs with Winston
- **Graceful Degradation**: System continues functioning during partial failures

### Security
- **Input Validation**: All inputs validated using express-validator
- **Rate Limiting**: Per-IP and per-endpoint rate limits
- **Security Headers**: Helmet.js provides security headers
- **Environment Variables**: Sensitive data stored in environment variables

### Code Quality
- **Separation of Concerns**: Clear separation between routes, services, and models
- **Error Boundaries**: Proper error propagation and handling
- **Consistent API**: RESTful endpoints with consistent response format
- **Documentation**: Comprehensive inline and README documentation

## 🚀 Deployment

### Environment Variables for Production
```env
NODE_ENV=production
MONGO_URI=<your-atlas-connection-string>
LOG_LEVEL=warn
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100
```

### Deployment Platforms
- **Heroku**: `git push heroku main`
- **Railway**: Connect GitHub repository
- **DigitalOcean App Platform**: Deploy from GitHub
- **AWS/Azure**: Use container deployment

### Production Considerations
- Set up MongoDB Atlas with proper security rules
- Configure environment-specific rate limits
- Set up log aggregation (ELK stack, Papertrail, etc.)
- Implement health checks and monitoring
- Use PM2 for process management

## 📊 Monitoring & Logging

### Log Levels
- **Error**: Critical errors that need immediate attention
- **Warn**: Warning conditions that should be monitored
- **Info**: General operational information
- **Debug**: Detailed information for debugging

### Log Files
- `logs/error.log`: Error-level logs only
- `logs/combined.log`: All logs
- Console output in development mode

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License.

## 📞 Support

For support, please contact the development team or create an issue in the repository.
