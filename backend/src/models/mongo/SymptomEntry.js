const mongoose = require('mongoose');

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

const extractedTagsSchema = new mongoose.Schema(
  {
    categoriesMentioned: {
      type: [String],
      default: [],
    },
    severityModifier: {
      type: Number,
      default: 0,
    },
    triggers: {
      type: [String],
      default: [],
    },
    llmModel: String,
    extractedAt: Date,
    userConfirmed: {
      type: Boolean,
      default: false,
    },
    extractionFailed: {
      type: Boolean,
      default: false,
    },
  },
  {
    _id: false,
    strict: 'throw',
  },
);

const symptomEntrySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: ['tremor', 'memory', 'speech', 'sleep', 'mood', 'motor', 'other'],
      required: true,
    },
    severity: {
      type: Number,
      min: 1,
      max: 5,
      required: true,
    },
    rawNote: {
      type: String,
      maxlength: 2000,
      default: '',
    },
    extractedTags: {
      type: extractedTagsSchema,
      default: () => ({}),
    },
    occurredAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
    editableUntil: {
      type: Date,
      required: true,
      default() {
        return new Date(this.createdAt.getTime() + DAY_IN_MILLISECONDS);
      },
    },
  },
  {
    collection: 'symptom_entries',
    timestamps: true,
    strict: 'throw',
  },
);

module.exports =
  mongoose.models.SymptomEntry || mongoose.model('SymptomEntry', symptomEntrySchema);
