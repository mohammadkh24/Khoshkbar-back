const mongoose = require("mongoose");

const schema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: "main",
      unique: true,
      immutable: true,
    },

    shippingCost: {
      type: Number,
      default: 75000,
      min: 0,
    },

    freeShippingThreshold: {
      type: Number,
      default: 1500000,
      min: 0,
    },

    paymentMethods: {
      online: {
        type: Boolean,
        default: true,
      },
      cashOnDelivery: {
        type: Boolean,
        default: false,
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("StoreSettings", schema);
