const router = require("express").Router();
const Product = require("../models/Product");
const Category = require("../models/Category");
const Order = require("../models/Order");
const { sendNewOrderPush } = require("../services/push");

router.get("/categories", async (req, res) =>
  res.json(await Category.find().sort("name"))
);
router.get("/products", async (req, res) => {
  const { category, search, featured, sort = "newest" } = req.query;
  const filter = { active: true };
  if (category) filter.category = category;
  if (featured === "true") filter.featured = true;
  if (search) filter.name = { $regex: search, $options: "i" };
  const sortBy =
    sort === "price_asc"
      ? { price: 1 }
      : sort === "price_desc"
      ? { price: -1 }
      : { createdAt: -1 };
  const products = await Product.find(filter).populate("category").sort(sortBy);
  res.json(products);
});
router.get("/products/:id", async (req, res) => {
  const product = await Product.findOne({
    $or: [
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
      { slug: req.params.id },
    ],
    active: true,
  }).populate("category");
  if (!product) return res.status(404).json({ message: "محصول پیدا نشد." });
  res.json(product);
});
router.post("/orders", async (req, res) => {
  const { customer, items, paymentMethod, note } = req.body;
  if (
    !customer?.name ||
    !/^09\d{9}$/.test(customer.phone || "") ||
    !customer.address ||
    !Array.isArray(items) ||
    !items.length
  )
    return res
      .status(400)
      .json({ message: "اطلاعات سفارش کامل یا معتبر نیست." });
  const ids = items.map((i) => i.productId);
  const products = await Product.find({ _id: { $in: ids }, active: true });
  if (products.length !== new Set(ids.map(String)).size)
    return res
      .status(400)
      .json({ message: "یکی از محصولات دیگر در دسترس نیست." });
  const orderItems = items.map((item) => {
    const p = products.find((x) => x._id.toString() === item.productId);
    const quantity = Math.max(1, Math.floor(Number(item.quantity) || 1));
    let price = p.price;
    let variantId = "";
    let variantLabel = "";
    if (p.saleType === "weight") {
      const option = p.weightOptions.id(item.variantId);
      if (!option)
        throw Object.assign(
          new Error(`وزن انتخاب‌شده برای ${p.name} معتبر نیست.`),
          { status: 400 }
        );
      if (option.stock < quantity)
        throw Object.assign(
          new Error(`موجودی ${p.name} (${option.label}) کافی نیست.`),
          { status: 400 }
        );
      price = option.price;
      variantId = option._id.toString();
      variantLabel = option.label;
    } else if (p.stock < quantity) {
      throw Object.assign(new Error(`موجودی ${p.name} کافی نیست.`), {
        status: 400,
      });
    }
    return {
      product: p._id,
      name: p.name,
      image: p.image,
      price,
      quantity,
      variantId,
      variantLabel,
    };
  });
  for (const item of orderItems) {
    if (item.variantId) {
      const updated = await Product.updateOne(
        {
          _id: item.product,
          "weightOptions._id": item.variantId,
          "weightOptions.stock": { $gte: item.quantity },
        },
        { $inc: { "weightOptions.$.stock": -item.quantity } }
      );
      if (!updated.modifiedCount)
        throw Object.assign(new Error(`موجودی ${item.name} کافی نیست.`), {
          status: 400,
        });
    } else {
      const updated = await Product.updateOne(
        { _id: item.product, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } }
      );
      if (!updated.modifiedCount)
        throw Object.assign(new Error(`موجودی ${item.name} کافی نیست.`), {
          status: 400,
        });
    }
  }
  const subtotal = orderItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const order = await Order.create({
    orderNumber: `KH-${Date.now().toString().slice(-8)}`,
    customer,
    items: orderItems,
    subtotal,
    shipping: subtotal >= 1500000 ? 0 : 75000,
    total: subtotal + (subtotal >= 1500000 ? 0 : 75000),
    paymentMethod: paymentMethod || "cash_on_delivery",
    note,
  });
  // Push the new order to authenticated admin streams only after MongoDB saved it.
  const event = {
    _id: order._id,
    orderNumber: order.orderNumber,
    customer: order.customer,
    items: order.items,
    subtotal: order.subtotal,
    shipping: order.shipping,
    total: order.total,
    paymentMethod: order.paymentMethod,
    status: order.status,
    note: order.note,
    createdAt: order.createdAt,
  };
  const adminStreams = req.app.locals.adminStreams;
  if (adminStreams) {
    const payload = `event: order:new\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of adminStreams) {
      try {
        client.write(payload);
      } catch {
        adminStreams.delete(client);
      }
    }
  }

  // Browser push also reaches the admin when the dashboard is not open.
  sendNewOrderPush(event).catch((error) =>
    console.error("Could not send new-order push:", error.message)
  );

  res.status(201).json({
    message: "سفارش شما با موفقیت ثبت شد.",
    orderNumber: order.orderNumber,
    total: order.total,
  });
});
module.exports = router;
