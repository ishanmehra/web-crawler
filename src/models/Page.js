const mongoose = require('mongoose');
const validator = require('validator');

const LinkSchema = new mongoose.Schema({
  url: {
    type: String,
    required: [true, 'URL is required'],
    validate: {
      validator: function(value) {
        return validator.isURL(value, { require_protocol: true });
      },
      message: 'Invalid URL format'
    }
  },
  type: {
    type: String,
    enum: {
      values: ['internal', 'external'],
      message: 'Link type must be either internal or external'
    },
    required: [true, 'Link type is required']
  },
  anchor: {
    type: String,
    trim: true,
    maxlength: [500, 'Anchor text cannot exceed 500 characters']
  }
}, { _id: false });

const PageSchema = new mongoose.Schema({
  url: {
    type: String,
    required: [true, 'URL is required'],
    unique: true,
    validate: {
      validator: function(value) {
        return validator.isURL(value, { require_protocol: true });
      },
      message: 'Invalid URL format'
    },
    index: true
  },
  domain: {
    type: String,
    required: [true, 'Domain is required'],
    index: true
  },
  title: {
    type: String,
    trim: true,
    maxlength: [200, 'Title cannot exceed 200 characters']
  },
  description: {
    type: String,
    trim: true,
    maxlength: [500, 'Description cannot exceed 500 characters']
  },
  html: {
    type: String,
    select: false // Don't include HTML by default in queries
  },
  outgoingLinks: [LinkSchema],
  incomingLinksCount: {
    type: Number,
    default: 0,
    index: true
  },
  incomingLinks: [{
    type: String,
    validate: {
      validator: function(value) {
        return validator.isURL(value, { require_protocol: true });
      },
      message: 'Invalid incoming link URL format'
    }
  }],
  crawlStatus: {
    type: String,
    enum: ['pending', 'crawling', 'completed', 'failed'],
    default: 'pending',
    index: true
  },
  crawlError: {
    type: String,
    maxlength: [1000, 'Crawl error message cannot exceed 1000 characters']
  },
  lastCrawled: {
    type: Date,
    index: true
  },
  responseTime: {
    type: Number,
    min: 0
  },
  statusCode: {
    type: Number,
    min: 100,
    max: 599
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Compound indexes for better query performance
PageSchema.index({ domain: 1, crawlStatus: 1 });
PageSchema.index({ incomingLinksCount: -1, crawlStatus: 1 });
PageSchema.index({ createdAt: 1 });

// Virtual for external links count
PageSchema.virtual('externalLinksCount').get(function() {
  return this.outgoingLinks.filter(link => link.type === 'external').length;
});

// Virtual for internal links count
PageSchema.virtual('internalLinksCount').get(function() {
  return this.outgoingLinks.filter(link => link.type === 'internal').length;
});

// Pre-save middleware to extract domain from URL
PageSchema.pre('save', function(next) {
  if (this.isModified('url')) {
    try {
      const urlObj = new URL(this.url);
      this.domain = urlObj.hostname;
    } catch (error) {
      return next(new Error('Invalid URL format'));
    }
  }
  next();
});

// Static method to get top linked pages
PageSchema.statics.getTopLinkedPages = function(limit = 10) {
  return this.find({ crawlStatus: 'completed' })
    .sort({ incomingLinksCount: -1 })
    .limit(limit)
    .select('url title incomingLinksCount domain');
};

// Static method to get pages linking to a specific URL
PageSchema.statics.getPagesLinkingTo = function(targetUrl) {
  return this.find({ 
    incomingLinks: targetUrl,
    crawlStatus: 'completed'
  }).select('url title domain');
};

// Instance method to update incoming links count
PageSchema.methods.updateIncomingLinksCount = function() {
  this.incomingLinksCount = this.incomingLinks.length;
  return this.save();
};

module.exports = mongoose.model('Page', PageSchema);