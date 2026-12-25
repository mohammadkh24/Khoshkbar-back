
const router = require("express").Router();
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { promisify } = require("util");
const readFile = promisify(fs.readFile);
const unlink = promisify(fs.unlink);
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const auth = require("../middleware/auth");
const User = require("../models/User");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Order = require("../models/Order");
const StoreSettings = require("../models/StoreSettings");
const PushSubscription = require("../models/PushSubscription");
const { isPushConfigured } = require("../services/push");

router.post("/login", async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: String(email || "").toLowerCase() });

  if (!user || !(await bcrypt.compare(password || "", user.password))) {
    return res.status(401).json({ message: "ایمیل یا رمز عبور اشتباه است." });
  }

  res.json({
    token: jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
      expiresIn: "12h",
    }),
    admin: { name: user.name, email: user.email },
  });
});

router.use(auth);

// Store settings
async function getStoreSettings() {
  return StoreSettings.findOneAndUpdate(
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
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    }
  );
}

router.get("/settings", async (_req, res) => {
  const settings = await getStoreSettings();
  res.json(settings);
});


router.put("/settings", async (req, res) => {
  try {
    // ابتدا مطمئن می‌شویم تنظیمات فروشگاه وجود دارند.
    const currentSettings = await getStoreSettings();
    const updates = {};

    // Shipping settings
    if (req.body.shippingCost !== undefined) {
      const shippingCost = Number(req.body.shippingCost);

      if (!Number.isFinite(shippingCost) || shippingCost < 0) {
        return res.status(400).json({
          message: "هزینه ارسال باید عددی معتبر و غیرمنفی باشد.",
        });
      }

      updates.shippingCost = Math.round(shippingCost);
    }

    if (req.body.freeShippingThreshold !== undefined) {
      const freeShippingThreshold = Number(
        req.body.freeShippingThreshold
      );

      if (
        !Number.isFinite(freeShippingThreshold) ||
        freeShippingThreshold < 0
      ) {
        return res.status(400).json({
          message: "حداقل مبلغ ارسال رایگان باید عددی معتبر و غیرمنفی باشد.",
        });
      }

      updates.freeShippingThreshold = Math.round(
        freeShippingThreshold
      );
    }

    // Payment methods settings
    if (req.body.paymentMethods !== undefined) {
      const incomingMethods = req.body.paymentMethods;

      if (
        typeof incomingMethods !== "object" ||
        incomingMethods === null ||
        Array.isArray(incomingMethods)
      ) {
        return res.status(400).json({
          message: "تنظیمات روش‌های پرداخت معتبر نیست.",
        });
      }

      const paymentMethods = {
        online:
          incomingMethods.online !== undefined
            ? incomingMethods.online
            : currentSettings.paymentMethods?.online ?? true,

        cashOnDelivery:
          incomingMethods.cashOnDelivery !== undefined
            ? incomingMethods.cashOnDelivery
            : currentSettings.paymentMethods?.cashOnDelivery ?? false,
      };

      if (
        typeof paymentMethods.online !== "boolean" ||
        typeof paymentMethods.cashOnDelivery !== "boolean"
      ) {
        return res.status(400).json({
          message: "وضعیت روش‌های پرداخت باید فعال یا غیرفعال باشد.",
        });
      }

      if (!paymentMethods.online && !paymentMethods.cashOnDelivery) {
        return res.status(400).json({
          message: "حداقل یک روش پرداخت باید فعال باشد.",
        });
      }

      updates.paymentMethods = paymentMethods;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        message: "هیچ تنظیماتی برای ذخیره ارسال نشده است.",
      });
    }

    const settings = await StoreSettings.findOneAndUpdate(
      { key: "main" },
      { $set: updates },
      {
        new: true,
        runValidators: true,
      }
    );

    return res.json({
      message: "تنظیمات فروشگاه ذخیره شد.",
      settings,
    });
  } catch (error) {
    console.error("Save store settings error:", error);

    return res.status(500).json({
      message: "ذخیره تنظیمات فروشگاه انجام نشد.",
    });
  }
});


// Web Push
router.get("/push/vapid-public", (req, res) => {
  if (!isPushConfigured()) {
    return res
      .status(503)
      .json({ message: "کلیدهای اعلان مرورگر روی سرور تنظیم نشده‌اند." });
  }

  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

router.post("/push/subscribe", async (req, res) => {
  const subscription = req.body;

  if (
    !subscription?.endpoint ||
    !subscription?.keys?.p256dh ||
    !subscription?.keys?.auth
  ) {
    return res
      .status(400)
      .json({ message: "اطلاعات اشتراک مرورگر معتبر نیست." });
  }

  await PushSubscription.findOneAndUpdate(
    { endpoint: subscription.endpoint },
    {
      adminId: req.admin.id,
      endpoint: subscription.endpoint,
      keys: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  res.status(201).json({ message: "اعلان‌های مرورگر فعال شدند." });
});

router.delete("/push/subscribe", async (req, res) => {
  const endpoint = req.body?.endpoint;

  if (endpoint) {
    await PushSubscription.deleteOne({ endpoint, adminId: req.admin.id });
  }

  res.json({ message: "اشتراک اعلان حذف شد." });
});

// Server-sent event stream
router.get("/events", (req, res) => {
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  res.flushHeaders?.();
  res.write("event: connected\ndata: {}\n\n");

  const streams = req.app.locals.adminStreams;
  streams.add(res);

  const keepAlive = setInterval(() => {
    if (!res.writableEnded) res.write(": keep-alive\n\n");
  }, 25000);

  res.on("close", () => {
    clearInterval(keepAlive);
    streams.delete(res);
  });
});

// Image uploads
const configuredProductDir = path.resolve(
  process.env.UPLOAD_DIR || path.join(__dirname, "../../uploads/products")
);

const uploadsRoot = path.resolve(configuredProductDir, "..");
const productUploadDir = configuredProductDir;
const categoryUploadDir = path.join(uploadsRoot, "categories");

fs.mkdirSync(productUploadDir, { recursive: true });
fs.mkdirSync(categoryUploadDir, { recursive: true });

const allowedImageTypes = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

function createImageUploader(destination) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, destination),
    filename: (_req, file, cb) => {
      const ext = allowedImageTypes[file.mimetype];

      cb(
        null,
        `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext || ""}`
      );
    },
  });

  return multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (!allowedImageTypes[file.mimetype]) {
        const error = new Error("فرمت تصویر باید JPG، PNG، WEBP یا GIF باشد.");
        error.status = 400;
        return cb(error);
      }

      cb(null, true);
    },
  });
}

const productUpload = createImageUploader(productUploadDir);
const categoryUpload = createImageUploader(categoryUploadDir);

function handleImageUpload(uploader, folder) {
  return (req, res, next) => {
    uploader.single("image")(req, res, async (error) => {
      if (error) {
        if (error.code === "LIMIT_FILE_SIZE") {
          error.message = "حجم تصویر نباید بیشتر از ۵ مگابایت باشد.";
        }

        error.status = error.status || 400;
        return next(error);
      }

      if (!req.file) {
        return res.status(400).json({ message: "یک تصویر معتبر انتخاب کنید." });
      }

      try {
        const buffer = await readFile(req.file.path);

        const valid =
          (req.file.mimetype === "image/jpeg" &&
            buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) ||
          (req.file.mimetype === "image/png" &&
            buffer
              .subarray(0, 8)
              .equals(
                Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
              )) ||
          (req.file.mimetype === "image/gif" &&
            ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString())) ||
          (req.file.mimetype === "image/webp" &&
            buffer.subarray(0, 4).toString() === "RIFF" &&
            buffer.subarray(8, 12).toString() === "WEBP");

        if (!valid) {
          await unlink(req.file.path);

          return res.status(400).json({
            message: "محتوای فایل با فرمت تصویر انتخاب‌شده مطابقت ندارد.",
          });
        }

        const base = (
          process.env.PUBLIC_API_URL || `${req.protocol}://${req.get("host")}`
        )
          .replace(/\/+$/, "")
          .replace(/\/api$/, "");

        const relativePath = `/uploads/${folder}/${req.file.filename}`;

        return res.status(201).json({
          url: `${base}${relativePath}`,
          path: relativePath,
          filename: req.file.filename,
          size: req.file.size,
          mimeType: req.file.mimetype,
        });
      } catch (uploadError) {
        return next(uploadError);
      }
    });
  };
}

router.post("/upload", handleImageUpload(productUpload, "products"));

router.post(
  "/upload/category",
  handleImageUpload(categoryUpload, "categories")
);

// Dashboard stats
router.get("/stats", async (req, res) => {
  const [products, orders, pending, revenue] = await Promise.all([
    Product.countDocuments(),
    Order.countDocuments(),
    Order.countDocuments({ status: "pending" }),
    Order.aggregate([
      { $match: { status: { $ne: "cancelled" } } },
      { $group: { _id: null, total: { $sum: "$total" } } },
    ]),
  ]);

  res.json({
    products,
    orders,
    pending,
    revenue: revenue[0]?.total || 0,
  });
});

// Products
router.get("/products", async (req, res) => {
  res.json(await Product.find().populate("category").sort("-createdAt"));
});

router.post("/products", async (req, res) => {
  try {
    const data = {
      ...req.body,
      packagingCost: Math.max(0, Number(req.body.packagingCost) || 0),
      weightOptions: (req.body.weightOptions || []).map((option) => ({
        ...option,
        packagingCost: Math.max(0, Number(option.packagingCost) || 0),
      })),
    };

    const product = await Product.create(data);

    res.status(201).json(product);
  } catch (e) {
    res.status(400).json({
      message:
        e.code === 11000
          ? "این آدرس محصول قبلاً استفاده شده."
          : e.message,
    });
  }
});

router.put("/products/:id", async (req, res) => {
  try {
    const data = {
      ...req.body,
      packagingCost: Math.max(0, Number(req.body.packagingCost) || 0),
      weightOptions: (req.body.weightOptions || []).map((option) => ({
        ...option,
        packagingCost: Math.max(0, Number(option.packagingCost) || 0),
      })),
    };

    const product = await Product.findByIdAndUpdate(req.params.id, data, {
      new: true,
      runValidators: true,
    });

    if (!product) {
      return res.status(404).json({ message: "محصول پیدا نشد." });
    }

    res.json(product);
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
});

router.delete("/products/:id", async (req, res) => {
  await Product.findByIdAndDelete(req.params.id);
  res.json({ message: "محصول حذف شد." });
});

// Categories
router.get("/categories", async (req, res) => {
  res.json(await Category.find().sort("name"));
});

router.post("/categories", async (req, res) => {
  try {
    res.status(201).json(await Category.create(req.body));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
});

router.put("/categories/:id", async (req, res) => {
  const c = await Category.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true,
  });

  if (!c) {
    return res.status(404).json({ message: "دسته‌بندی پیدا نشد." });
  }

  res.json(c);
});

router.delete("/categories/:id", async (req, res) => {
  if (await Product.exists({ category: req.params.id })) {
    return res
      .status(400)
      .json({ message: "ابتدا محصولات این دسته‌بندی را منتقل یا حذف کنید." });
  }

  await Category.findByIdAndDelete(req.params.id);
  res.json({ message: "دسته‌بندی حذف شد." });
});

// Orders
router.get("/orders", async (req, res) => {
  res.json(await Order.find().sort("-createdAt"));
});

// Update order fulfillment status
router.patch("/orders/:id/status", async (req, res) => {
  const allowed = [
    "pending",
    "confirmed",
    "preparing",
    "shipped",
    "delivered",
    "cancelled",
  ];

  if (!allowed.includes(req.body.status)) {
    return res.status(400).json({ message: "وضعیت نامعتبر است." });
  }

  const order = await Order.findByIdAndUpdate(
    req.params.id,
    { status: req.body.status },
    { new: true, runValidators: true }
  );

  if (!order) {
    return res.status(404).json({ message: "سفارش پیدا نشد." });
  }

  res.json(order);
});

// Update payment status independently from order status
// Update payment status independently from order status

router.patch("/orders/:id/payment", async (req, res) => {
  const allowed = ["pending", "unpaid", "paid"];

  if (!allowed.includes(req.body.paymentStatus)) {
    return res.status(400).json({
      message: "وضعیت پرداخت نامعتبر است.",
    });
  }

  const order = await Order.findById(req.params.id);

  if (!order) {
    return res.status(404).json({
      message: "سفارش پیدا نشد.",
    });
  }

  if (
    order.paymentMethod === "cash_on_delivery" &&
    req.body.paymentStatus === "pending"
  ) {
    return res.status(400).json({
      message: "برای پرداخت در محل، وضعیت در انتظار تأیید قابل استفاده نیست.",
    });
  }

  order.paymentStatus = req.body.paymentStatus;

  // با تأیید پرداخت، سفارش نیز تأیید می‌شود.
  if (req.body.paymentStatus === "paid") {
    order.status = "confirmed";
  }

  await order.save();

  return res.json({
    message:
      req.body.paymentStatus === "paid"
        ? "پرداخت تأیید شد و وضعیت سفارش به تأیید شده تغییر کرد."
        : "وضعیت پرداخت سفارش به‌روزرسانی شد.",
    order,
  });
});


module.exports = router;
