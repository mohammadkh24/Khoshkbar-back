require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");
const Category = require("./models/Category");
const Product = require("./models/Product");
(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const password = await bcrypt.hash(
    process.env.ADMIN_PASSWORD || "ChangeMe123!",
    12
  );
  await User.findOneAndUpdate(
    { email: (process.env.ADMIN_EMAIL || "admin@example.com").toLowerCase() },
    {
      name: process.env.ADMIN_NAME || "مدیر فروشگاه",
      email: (process.env.ADMIN_EMAIL || "admin@example.com").toLowerCase(),
      password,
    },
    { upsert: true, new: true }
  );
  const cats = [
    {
      name: "آجیل و مغزها",
      slug: "nuts",
      description: "انتخابی تازه و خوش‌طعم برای هر روز",
      image:
        "https://images.unsplash.com/photo-1508061253366-f7da158b6d46?w=900",
    },
    {
      name: "خشکبار و میوه خشک",
      slug: "dried-fruit",
      description: "طعم شیرین طبیعت در هر برش",
      image:
        "https://images.unsplash.com/photo-1596591606975-97ee5cef3a1e?w=900",
    },
    {
      name: "تخمه و دانه‌ها",
      slug: "seeds",
      description: "تنقلات خوشمزه و سالم",
      image:
        "https://images.unsplash.com/photo-1599599810694-b5b37304c041?w=900",
    },
    {
      name: "خرما و محصولات طبیعی",
      slug: "dates",
      description: "شیرینی طبیعی و انرژی‌بخش",
      image:
        "https://images.unsplash.com/photo-1604495772376-9657f0035eb5?w=900",
    },
  ];
  for (const c of cats)
    await Category.findOneAndUpdate({ slug: c.slug }, c, {
      upsert: true,
      new: true,
    });
  const all = await Category.find();
  const samples = [
    [
      "پسته اکبری دستچین",
      "pistachio-akbari",
      890000,
      "nuts",
      "https://images.unsplash.com/photo-1615485500704-8e990f9900f5?w=900",
      "پسته اکبری خوش‌خندان، تازه و باکیفیت.",
    ],
    [
      "مغز بادام درختی",
      "almond-kernel",
      620000,
      "nuts",
      "https://images.unsplash.com/photo-1508061253366-f7da158b6d46?w=900",
      "بادام درختی درجه یک با طعمی ملایم و دلپذیر.",
    ],
    [
      "گردو ایرانی",
      "iranian-walnut",
      540000,
      "nuts",
      "https://images.unsplash.com/photo-1563412885-1395d6b7a2c7?w=900",
      "مغز گردوی تازه و خوش‌رنگ.",
    ],
    [
      "انجیر خشک ممتاز",
      "dried-fig",
      480000,
      "dried-fruit",
      "https://images.unsplash.com/photo-1596591606975-97ee5cef3a1e?w=900",
      "انجیر خشک شیرین و گوشتی.",
    ],
    [
      "توت خشک",
      "dried-mulberry",
      390000,
      "dried-fruit",
      "https://images.unsplash.com/photo-1596591606975-97ee5cef3a1e?w=900",
      "توت خشک طبیعی، بدون افزودنی.",
    ],
    [
      "تخمه کدو گوشتی",
      "pumpkin-seeds",
      260000,
      "seeds",
      "https://images.unsplash.com/photo-1599599810694-b5b37304c041?w=900",
      "تخمه کدو برشته و خوش‌خوراک.",
    ],
    [
      "خرما پیارم",
      "piyaram-dates",
      450000,
      "dates",
      "https://images.unsplash.com/photo-1604495772376-9657f0035eb5?w=900",
      "خرمای پیارم با بافتی لطیف و طعم کاراملی.",
    ],
    [
      "برگه زردآلو",
      "dried-apricot",
      320000,
      "dried-fruit",
      "https://images.unsplash.com/photo-1596591606975-97ee5cef3a1e?w=900",
      "برگه زردآلوی خوش‌رنگ و آفتابی.",
    ],
  ];
  for (const [name, slug, price, cat, image, description] of samples)
    await Product.findOneAndUpdate(
      { slug },
      {
        name,
        slug,
        price,
        category: all.find((c) => c.slug === cat)._id,
        image,
        description,
        stock: 30,
        featured: ["pistachio-akbari", "dried-fig", "piyaram-dates"].includes(
          slug
        ),
        active: true,
      },
      { upsert: true, new: true }
    );
  console.log("Admin and sample catalog are ready.");
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
