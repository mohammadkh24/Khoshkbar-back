
const router = require("express").Router();
const Product = require("../models/Product");
const Category = require("../models/Category");
const Order = require("../models/Order");
const StoreSettings = require("../models/StoreSettings");
const { sendNewOrderPush } = require("../services/push");

// Get public shipping settings
router.get("/settings/shipping", async (_req, res) => {
  try {
    const settings = await StoreSettings.findOneAndUpdate(
      { key: "main" },
      {
        $setOnInsert: {
          shippingCost: 75000,
          freeShippingThreshold: 1500000,
          paymentMethods: {
            online: true,
            cashOnDelivery: false,
          },
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).select("shippingCost freeShippingThreshold");

    res.json({
      shippingCost: settings.shippingCost,
      freeShippingThreshold: settings.freeShippingThreshold,
    });
  } catch (error) {
    console.error("Shipping settings error:", error);
    res.status(500).json({
      message: "دریافت تنظیمات ارسال ناموفق بود.",
    });
  }
});

// Get active payment methods
router.get("/settings/payment-methods", async (_req, res) => {
  try {
    const settings = await StoreSettings.findOneAndUpdate(
      { key: "main" },
      {
        $setOnInsert: {
          shippingCost: 75000,
          freeShippingThreshold: 1500000,
          paymentMethods: {
            online: true,
            cashOnDelivery: false,
          },
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).select("paymentMethods");

    res.json({
      paymentMethods: {
        online: settings.paymentMethods?.online ?? true,
        cashOnDelivery:
          settings.paymentMethods?.cashOnDelivery ?? false,
      },
    });
  } catch (error) {
    console.error("Payment methods settings error:", error);
    res.status(500).json({
      message: "دریافت تنظیمات روش‌های پرداخت ناموفق بود.",
    });
  }
});

// Categories
router.get("/categories", async (req, res) => {
  try {
    res.json(await Category.find().sort("name"));
  } catch (error) {
    res.status(500).json({
      message: "دریافت دسته‌بندی‌ها ناموفق بود.",
    });
  }
});

// Products
router.get("/products", async (req, res) => {
  try {
    const { category, search, featured, sort = "newest" } = req.query;

    const filter = { active: true };

    if (category) filter.category = category;
    if (featured === "true") filter.featured = true;
    if (search) filter.name = { $regex: search, $options: "i" };

    const products = await Product.find(filter).populate("category");

    if (sort === "price_asc" || sort === "price_desc") {
      const getFinalPrice = (product) => {
        if (product.saleType === "weight") {
          const prices = (product.weightOptions || []).map(
            (option) =>
              Number(option.price || 0) +
              Number(option.packagingCost || 0)
          );

          return prices.length ? Math.min(...prices) : 0;
        }

        return (
          Number(product.price || 0) +
          Number(product.packagingCost || 0)
        );
      };

      products.sort((a, b) => {
        const difference = getFinalPrice(a) - getFinalPrice(b);
        return sort === "price_asc" ? difference : -difference;
      });
    } else {
      products.sort((a, b) => b.createdAt - a.createdAt);
    }

    res.json(products);
  } catch (error) {
    res.status(500).json({
      message: "دریافت محصولات ناموفق بود.",
    });
  }
});

// Single product
router.get("/products/:id", async (req, res) => {
  try {
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(req.params.id);

    const product = await Product.findOne({
      $or: [
        { _id: isObjectId ? req.params.id : null },
        { slug: req.params.id },
      ],
      active: true,
    }).populate("category");

    if (!product) {
      return res.status(404).json({
        message: "محصول پیدا نشد.",
      });
    }

    res.json(product);
  } catch (error) {
    res.status(500).json({
      message: "دریافت محصول ناموفق بود.",
    });
  }
});

// Create order
router.post("/orders", async (req, res) => {
  const updatedStocks = [];
  let createdOrder = null;

  try {
    const { customer, items, paymentMethod, note } = req.body;

    // Validate customer information
    if (
      !customer?.name?.trim() ||
      !/^09\d{9}$/.test(customer.phone || "") ||
      !customer.address?.trim() ||
      !Array.isArray(items) ||
      !items.length
    ) {
      return res.status(400).json({
        message: "اطلاعات سفارش کامل یا معتبر نیست.",
      });
    }

    // Validate payment method
    const allowedPaymentMethods = ["online", "cash_on_delivery"];

    if (!allowedPaymentMethods.includes(paymentMethod)) {
      return res.status(400).json({
        message: "روش پرداخت انتخاب‌شده معتبر نیست.",
      });
    }

    // Read current payment settings from database
    const storeSettings = await StoreSettings.findOneAndUpdate(
      { key: "main" },
      {
        $setOnInsert: {
          shippingCost: 75000,
          freeShippingThreshold: 1500000,
          paymentMethods: {
            online: true,
            cashOnDelivery: false,
          },
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    const activePaymentMethods = {
      online: storeSettings.paymentMethods?.online ?? true,
      cashOnDelivery:
        storeSettings.paymentMethods?.cashOnDelivery ?? false,
    };

    // Reject disabled payment methods
    const isPaymentMethodEnabled =
  paymentMethod === "online"
    ? activePaymentMethods.online
    : activePaymentMethods.cashOnDelivery;

if (!isPaymentMethodEnabled) {
  return res.status(400).json({
    message:
      "این روش پرداخت در حال حاضر غیرفعال است. لطفاً روش دیگری انتخاب کنید.",
  });
}

    // Validate product IDs and quantities
    for (const item of items) {
      if (
        !/^[0-9a-fA-F]{24}$/.test(String(item.productId || "")) ||
        !Number.isSafeInteger(Number(item.quantity)) ||
        Number(item.quantity) <= 0
      ) {
        return res.status(400).json({
          message: "اطلاعات یکی از محصولات یا تعداد آن معتبر نیست.",
        });
      }

      if (
        item.variantId &&
        !/^[0-9a-fA-F]{24}$/.test(String(item.variantId))
      ) {
        return res.status(400).json({
          message: "گزینه وزن انتخاب‌شده معتبر نیست.",
        });
      }
    }

    const productIds = [
      ...new Set(
        items.map((item) => String(item.productId).toLowerCase())
      ),
    ];

    const products = await Product.find({
      _id: { $in: productIds },
      active: true,
    });

    if (products.length !== productIds.length) {
      return res.status(400).json({
        message: "یکی از محصولات دیگر در دسترس نیست.",
      });
    }

    const productMap = new Map(
      products.map((product) => [
        product._id.toString().toLowerCase(),
        product,
      ])
    );

    const orderItems = [];
    const stockRequirements = new Map();

    // Prepare order items and aggregate stock requirements
    for (const item of items) {
      const product = productMap.get(
        String(item.productId).toLowerCase()
      );

      const quantity = Number(item.quantity);

      let price;
      let variantId = "";
      let variantLabel = "";

      if (product.saleType === "weight") {
        const option = product.weightOptions.id(item.variantId);

        if (!option) {
          throw Object.assign(
            new Error(
              `وزن انتخاب‌شده برای ${product.name} معتبر نیست.`
            ),
            { status: 400 }
          );
        }

        price =
          Number(option.price) +
          Number(option.packagingCost || 0);

        variantId = option._id.toString();
        variantLabel = option.label;

        const key = `${product._id}:${variantId}`;
        const existing = stockRequirements.get(key);

        if (existing) {
          existing.quantity += quantity;
        } else {
          stockRequirements.set(key, {
            productId: product._id,
            variantId,
            quantity,
            name: product.name,
          });
        }
      } else {
        if (item.variantId) {
          throw Object.assign(
            new Error(
              `گزینه انتخاب‌شده برای ${product.name} معتبر نیست.`
            ),
            { status: 400 }
          );
        }

        price =
          Number(product.price) +
          Number(product.packagingCost || 0);

        const key = `${product._id}:piece`;
        const existing = stockRequirements.get(key);

        if (existing) {
          existing.quantity += quantity;
        } else {
          stockRequirements.set(key, {
            productId: product._id,
            variantId: null,
            quantity,
            name: product.name,
          });
        }
      }

      orderItems.push({
        product: product._id,
        name: product.name,
        image: product.image,
        price,
        quantity,
        variantId,
        variantLabel,
      });
    }

    // Check and decrease stock
    for (const requirement of stockRequirements.values()) {
      let updated;

      if (requirement.variantId) {
        updated = await Product.updateOne(
          {
            _id: requirement.productId,
            active: true,
            weightOptions: {
              $elemMatch: {
                _id: requirement.variantId,
                stock: { $gte: requirement.quantity },
              },
            },
          },
          {
            $inc: {
              "weightOptions.$.stock": -requirement.quantity,
            },
          }
        );
      } else {
        updated = await Product.updateOne(
          {
            _id: requirement.productId,
            active: true,
            stock: { $gte: requirement.quantity },
          },
          {
            $inc: {
              stock: -requirement.quantity,
            },
          }
        );
      }

      if (!updated.modifiedCount) {
        throw Object.assign(
          new Error(`موجودی ${requirement.name} کافی نیست.`),
          { status: 400 }
        );
      }

      updatedStocks.push(requirement);
    }

    // Calculate totals
    const subtotal = orderItems.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );

    const shipping =
      subtotal >= Number(storeSettings.freeShippingThreshold || 0)
        ? 0
        : Number(storeSettings.shippingCost || 0);

    const total = subtotal + shipping;

    // Create order
    createdOrder = await Order.create({
      orderNumber: `KH-${Date.now().toString().slice(-8)}`,
      customer,
      items: orderItems,
      subtotal,
      shipping,
      total,
      paymentMethod,
      paymentStatus:
        paymentMethod === "online" ? "pending" : "unpaid",
      note: note || "",
    });

    // Admin notification payload
    const event = {
      _id: createdOrder._id,
      orderNumber: createdOrder.orderNumber,
      customer: createdOrder.customer,
      items: createdOrder.items,
      subtotal: createdOrder.subtotal,
      shipping: createdOrder.shipping,
      total: createdOrder.total,
      paymentMethod: createdOrder.paymentMethod,
      paymentStatus: createdOrder.paymentStatus,
      status: createdOrder.status,
      note: createdOrder.note,
      createdAt: createdOrder.createdAt,
    };

    // Live SSE notification
    const adminStreams = req.app.locals.adminStreams;

    if (adminStreams) {
      const payload =
        `event: order:new\ndata: ${JSON.stringify(event)}\n\n`;

      for (const client of adminStreams) {
        try {
          client.write(payload);
        } catch {
          adminStreams.delete(client);
        }
      }
    }

    // Browser push notification
    Promise.resolve()
      .then(() => sendNewOrderPush(event))
      .catch((error) => {
        console.error(
          "Could not send new-order push:",
          error.message
        );
      });

    return res.status(201).json({
      message: "سفارش شما با موفقیت ثبت شد.",
      orderNumber: createdOrder.orderNumber,
      total: createdOrder.total,
      paymentMethod: createdOrder.paymentMethod,
      paymentStatus: createdOrder.paymentStatus,
    });
  } catch (error) {
    console.error("Order creation error:", error);

    // Restore inventory if order creation failed
    if (!createdOrder && updatedStocks.length) {
      for (const requirement of updatedStocks) {
        try {
          if (requirement.variantId) {
            await Product.updateOne(
              {
                _id: requirement.productId,
                "weightOptions._id": requirement.variantId,
              },
              {
                $inc: {
                  "weightOptions.$.stock": requirement.quantity,
                },
              }
            );
          } else {
            await Product.updateOne(
              { _id: requirement.productId },
              {
                $inc: {
                  stock: requirement.quantity,
                },
              }
            );
          }
        } catch (restoreError) {
          console.error(
            "Could not restore product stock:",
            restoreError.message
          );
        }
      }
    }

    return res.status(error.status || 500).json({
      message:
        error.status === 400
          ? error.message
          : "ثبت سفارش با خطا مواجه شد. لطفاً دوباره تلاش کنید.",
    });
  }
});

module.exports = router;
