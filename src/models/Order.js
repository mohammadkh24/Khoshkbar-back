const mongoose = require("mongoose");
const itemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
    name: String,
    image: String,
    price: Number,
    quantity: Number,
    variantId: String,
    variantLabel: String,
  },
  { _id: false }
);
const schema = new mongoose.Schema(
  {
    orderNumber: { type: String, unique: true },
    customer: {
      name: String,
      phone: String,
      address: String,
      postalCode: String,
    },
    items: [itemSchema],
    subtotal: Number,
    shipping: { type: Number, default: 0 },
    total: Number,
    paymentMethod: { type: String, default: "cash_on_delivery" },
    status: {
      type: String,
      enum: [
        "pending",
        "confirmed",
        "preparing",
        "shipped",
        "delivered",
        "cancelled",
      ],
      default: "pending",
    },
    note: String,
  },
  { timestamps: true }
);
module.exports = mongoose.model("Order", schema);
