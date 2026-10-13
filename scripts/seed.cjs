"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// prisma/seed.ts
var import_client = require("@prisma/client");
var import_bcryptjs = __toESM(require("bcryptjs"));

// prisma/title-restore-data.ts
var TITLE_RESTORE = {
  "apartment-to-let-kiambu-kiambu-kes-17-000-month": { title: "2 bedroom, Jomoko", description: "Laundry area Ample parking Spacious lounge Private & public means of transport", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 17,000/month", generatedDescription: "Laundry area Ample parking Spacious lounge Private & public means of transport" },
  "house-to-let-kiambu-kiambu-kes-60-000-month": { title: "4 bedroom,jomoko", description: "All ensuite Spacious and well lit rooms Pet friendly compound Well fitted kitchen cabinets", generatedTitle: "House to Let in Kiambu, Kiambu  \u2014 KES 60,000/month", generatedDescription: "All ensuite Spacious and well lit rooms Pet friendly compound Well fitted kitchen cabinets" },
  "house-to-let-nairobi-nairobi-kes-70-000-month": { title: "3 bedroom to let, Kenyatta road,Ruiru", description: "3 bedroom all ensuite Modern flat roof design Located in a gated community 100 meters from the tarmac road Spacious rooms with quality finishes Serene,secure and family friendly neighborhood", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 70,000/month", generatedDescription: "3 bedroom all ensuite Modern flat roof design Located in a gated community 100 meters from the tarmac road Spacious rooms with quality finishes Serene,secure and family friendly neighborhood" },
  "apartment-to-let-nairobi-nairobi-kes-14-000-month": { title: "1 bedroom to let, Kasarani Sunton", description: "Safe neighborhood Water 24 7 Electricity by tokens With natural lighting", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 14,000/month", generatedDescription: "Safe neighborhood Water 24 7 Electricity by tokens With natural lighting" },
  "apartment-to-let-nairobi-nairobi-kes-8-000-month": { title: "Bedsitter to let, Kasarani Sunton", description: "With throughout water Electricity prepaid Safe neighborhood Wifi cables within reach", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 8,000/month", generatedDescription: "With throughout water Electricity prepaid Safe neighborhood Wifi cables within reach" },
  "apartment-to-let-nairobi-nairobi-kes-11-000-month": { title: "1 bedroom to let,Mwiki Kasarani", description: "Well lit With constant water supply Electricity prepaid Secure neighborhood Water 24 7", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 11,000/month", generatedDescription: "Well lit With constant water supply Electricity prepaid Secure neighborhood Water 24 7" },
  "apartment-to-let-nairobi-nairobi-kes-8-000-month-2": { title: "Bedsitter to let,Mwiki Kasarani", description: "Safe neighborhood Water 24 7 Inbuilt kitchen cabinets Installed instant shower Clean compound", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 8,000/month", generatedDescription: "Safe neighborhood Water 24 7 Inbuilt kitchen cabinets Installed instant shower Clean compound" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month": { title: "1 bedroom to let,Mwiki", description: "Has safe neighborhood Extensible curtains medal rods Reliable water supply Children playing ground Excellent finishes", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 10,000/month", generatedDescription: "Has safe neighborhood Extensible curtains medal rods Reliable water supply Children playing ground Excellent finishes" },
  "apartment-to-let-nairobi-nairobi-kes-17-000-month": { title: "2 bedroom to let,Mwiki", description: "At mwiki deliverance Kasarani In a safe neighborhood Reliable and constant water supply throughout Prepaid electricity", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 17,000/month", generatedDescription: "At mwiki deliverance Kasarani In a safe neighborhood Reliable and constant water supply throughout Prepaid electricity" },
  "apartment-to-let-kiambu-kiambu-kes-9-000-month": { title: "1 bedroom,Jomoko", description: "Installed instant shower Inbuilt wardrobes Fixed kitchen cabinets Water supply 24/7 Close to Thika Road", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 9,000/month", generatedDescription: "Installed instant shower Inbuilt wardrobes Fixed kitchen cabinets Water supply 24/7 Close to Thika Road" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-2": { title: "BOMALUXE RENTALS/ PROPERTY MANAGEMENT", description: "Bedsitters 1,2 bedroom 3 bedroom Own compound", generatedTitle: "Apartment to Let in Nairobi, NAIROBI  \u2014 KES 10,000/month", generatedDescription: "Bedsitters 1,2 bedroom 3 bedroom Own compound" },
  "house-to-let-nairobi-nairobi-kes-250-000-month": { title: "3 bedroom cottage to let,Karen", description: "Master ensuite Close kitchen Spacious lounge Wooden floor Shared parking Shared garden Easily accessible Security 24/7", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 250,000/month", generatedDescription: "Master ensuite Close kitchen Spacious lounge Wooden floor Shared parking Shared garden Easily accessible Security 24/7" },
  "apartment-to-let-nairobi-nairobi-kes-7-500-month": { title: "Bedsitter to let,Ruaka", description: "Has own gated community Security guaranteed Water supply through out Well built wardrobe Tiled floor WiFi", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 7,500/month", generatedDescription: "Has own gated community Security guaranteed Water supply through out Well built wardrobe Tiled floor WiFi" },
  "house-for-sale-nairobi-nairobi-kes-85-000-000": { title: "5 bedroom house for sale, Kitisuru", description: "Sitting in half an acre 5 bedroom all ensuite 2 fireplaces 2 car garage and an extra 6 72000L county water tank Stunning water fountains with gazebo", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 85,000,000", generatedDescription: "Sitting in half an acre 5 bedroom all ensuite 2 fireplaces 2 car garage and an extra 6 72000L county water tank Stunning water fountains with gazebo" },
  "house-for-sale-nairobi-nairobi-kes-80-000-000": { title: "5 bedroom all ensuite, Kitisuru", description: "A family room All ensuite bedrooms Walk in closet Solar water heated systems Solar street lighting Borehole water Shared swimming pool", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 80,000,000", generatedDescription: "A family room All ensuite bedrooms Walk in closet Solar water heated systems Solar street lighting Borehole water Shared swimming pool" },
  "apartment-to-let-karen-karen-kes-35-000-month": { title: "2 bedroom", description: "- To let -Executive apartments with modern finishes and fixtures -Spacious and well lit -Ample and secure parking -CCTV surveillance, 24/7 guarded security -Controlled biometrics access -Uninterrupted borehole water supply N/B it's on high demand", generatedTitle: "Apartment to Let in Karen, Karen  \u2014 KES 35,000/month", generatedDescription: "- To let -Executive apartments with modern finishes and fixtures -Spacious and well lit -Ample and secure parking -CCTV surveillance, 24/7 guarded security -Controlled biometrics access -Uninterrupted borehole water supply N/B it's on high demand" },
  "house-for-sale-nairobi-nairobi-kes-11-800-000": { title: "3-bedrooms, Ongata Rongai", description: "3-bedrooms all en-suite Inbuilt wardrobes Fitted kitchen Ample parking", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 11,800,000", generatedDescription: "3-bedrooms all en-suite Inbuilt wardrobes Fitted kitchen Ample parking" },
  "house-for-sale-nairobi-nairobi-kes-156-000-000": { title: "6-bedroom, Kitisuru", description: "6-bedroom+2 DSQ All en-suite 2 living room Modern fitted kitchen", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 156,000,000", generatedDescription: "6-bedroom+2 DSQ All en-suite 2 living room Modern fitted kitchen" },
  "apartment-to-let-kiambu-kiambu-kes-5-500-month": { title: "Bedsitters, Ndarasha", description: "Water throughout Spacious rooms Inbuilt wardrobes", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 5,500/month", generatedDescription: "Water throughout Spacious rooms Inbuilt wardrobes" },
  "apartment-to-let-kiambu-kiambu-kes-11-000-month": { title: "1-bedroom, Ndarasha", description: "One bedroom units Ample parking Spacious bedrooms.", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 11,000/month", generatedDescription: "One bedroom units Ample parking Spacious bedrooms." },
  "apartment-to-let-nairobi-nairobi-kes-7-000-month": { title: "Bedsitter, Rongai", description: "Inbuilt wardrobes Bedsitter Clean water supply Pre-paid tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 7,000/month", generatedDescription: "Inbuilt wardrobes Bedsitter Clean water supply Pre-paid tokens" },
  "apartment-to-let-nairobi-nairobi-kes-8-500-month": { title: "Bedsitter, Lang'ata", description: "Bedsitter Inbuilt wardrobes Pre-paid tokens Clean water supply", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 8,500/month", generatedDescription: "Bedsitter Inbuilt wardrobes Pre-paid tokens Clean water supply" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-3": { title: "Bedsitter, South B", description: "Bedsitter Inbuilt wardrobes Clean water supply Pre-paid tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 10,000/month", generatedDescription: "Bedsitter Inbuilt wardrobes Clean water supply Pre-paid tokens" },
  "apartment-to-let-nairobi-nairobi-kes-7-000-month-2": { title: "Bedsitter, Roysambu", description: "Bedsitter Inbuilt wardrobes Water available Pre-paid tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 7,000/month", generatedDescription: "Bedsitter Inbuilt wardrobes Water available Pre-paid tokens" },
  "apartment-to-let-nairobi-nairobi-kes-8-500-month-2": { title: "Bedsitter, Madaraka", description: "Bedsitter Inbuilt wardrobes Clean water supply Pre-paid tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 8,500/month", generatedDescription: "Bedsitter Inbuilt wardrobes Clean water supply Pre-paid tokens" },
  "apartment-to-let-nairobi-nairobi-kes-18-000-month": { title: "1-bedroom, Madaraka", description: "1-bedroom Inbuilt wardrobes Clean water supply 3 excellent finishes and spacious Ample parking", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 18,000/month", generatedDescription: "1-bedroom Inbuilt wardrobes Clean water supply 3 excellent finishes and spacious Ample parking" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month": { title: "1 bedroom to let,Kinoo, Ruaka", description: "50 metres from the highway Internet ready Water throughout Has a rooftop", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 15,000/month", generatedDescription: "50 metres from the highway Internet ready Water throughout Has a rooftop" },
  "apartment-to-let-kinoo-ruaka-kinoo-ruaka-kes-14-000-month": { title: "1 bedroom to let,Ruaka,Kinoo", description: "10 minutes from the highway Internet ready Excellent finishes and spacious Inbuilt wardrobe Water 24 7 Installed instant shower", generatedTitle: "Apartment to Let in Kinoo Ruaka, Kinoo Ruaka \u2014 KES 14,000/month", generatedDescription: "10 minutes from the highway Internet ready Excellent finishes and spacious Inbuilt wardrobe Water 24 7 Installed instant shower" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000": { title: "4 bedroom house for sale, ongata Rongai", description: "Spacious 4 bedrooms Stylish kitchen cabinets Separate dining area Comfortable living space Ideal for family living", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 20,000,000", generatedDescription: "Spacious 4 bedrooms Stylish kitchen cabinets Separate dining area Comfortable living space Ideal for family living" },
  "house-for-sale-nairobi-nairobi-kes-15-000-000": { title: "4 bedroom for sale, Kenyatta road", description: "All bedroom ensuite Open plan kitchen with pantries Laundry area Ample parking Bio digester Ready title deed Well manicured front garden", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 15,000,000", generatedDescription: "All bedroom ensuite Open plan kitchen with pantries Laundry area Ample parking Bio digester Ready title deed Well manicured front garden" },
  "house-for-sale-nairobi-nairobi-kes-18-000-000": { title: "3 bedroom for sale,Ruiru", description: "All bedroom ensuite In Ruiru Mugutha In a gated unit of 3 Sitting on a 40/90 plot Ready title deed", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 18,000,000", generatedDescription: "All bedroom ensuite In Ruiru Mugutha In a gated unit of 3 Sitting on a 40/90 plot Ready title deed" },
  "house-to-let-nairobi-nairobi-kes-180-000-month": { title: "5 bedroom all ensuite, Garden estate", description: "Located in a secured gated community of 8 units All bedroom ensuite Spacious living room with natural lighting Family room Study room", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 180,000/month", generatedDescription: "Located in a secured gated community of 8 units All bedroom ensuite Spacious living room with natural lighting Family room Study room" },
  "apartment-to-let-kiambu-kiambu-kes-6-800-month": { title: "Besitters,Sisal", description: "Water 24/7 Clean environment Good security", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 6,800/month", generatedDescription: "Water 24/7 Clean environment Good security" },
  "apartment-to-let-juja-juja-kes-8-000-month": { title: "Bedsitters,Starehe Juja", description: "Inbuilt kitchen cabinets Clean compound Well lit rooms Installed instant shower", generatedTitle: "Apartment to Let in Juja, Juja  \u2014 KES 8,000/month", generatedDescription: "Inbuilt kitchen cabinets Clean compound Well lit rooms Installed instant shower" },
  "apartment-to-let-kiambu-kiambu-kes-12-000-month": { title: "1- bedroom,Oasis", description: "Semi open kitchen Private balcony Rooftop area CCTV surveillance", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 12,000/month", generatedDescription: "Semi open kitchen Private balcony Rooftop area CCTV surveillance" },
  "apartment-to-let-kiambu-kiambu-kes-3-600-month": { title: "Single rooms,Oasis", description: "Water throughout Prepaid token Tiled floor Non shared toilet and bathroom", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 3,600/month", generatedDescription: "Water throughout Prepaid token Tiled floor Non shared toilet and bathroom" },
  "apartment-to-let-nairobi-nairobi-kes-85-000-month": { title: "3-bedrooms, Thome", description: "Spacious unit Prepaid tokens Water available Parking lot", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 85,000/month", generatedDescription: "Spacious unit Prepaid tokens Water available Parking lot" },
  "apartment-to-let-kiambu-kiambu-kes-6-000-month": { title: "Bedsitter, Juua", description: "Spacious unit Bedsitter prepaid tokens", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 6,000/month", generatedDescription: "Spacious unit Bedsitter prepaid tokens" },
  "apartment-to-let-nairobi-nairobi-kes-50-000-month": { title: "2-bedroom, Lang'ata", description: "2-bedroom Spacious unit Water available Prepaid electricity units", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 50,000/month", generatedDescription: "2-bedroom Spacious unit Water available Prepaid electricity units" },
  "apartment-to-let-mombasa-mombasa-kes-15-000-month": { title: "1 bedroom, Malindi", description: "1-bedroom Spacious unit Water available", generatedTitle: "Apartment to Let in Mombasa, Mombasa  \u2014 KES 15,000/month", generatedDescription: "1-bedroom Spacious unit Water available" },
  "apartment-to-let-kiambu-kiambu-kes-4-500-month": { title: "Double rooms,Makongeni", description: "Double rooms Inside toilet Clean compound Water throughout", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 4,500/month", generatedDescription: "Double rooms Inside toilet Clean compound Water throughout" },
  "apartment-to-let-kiambu-kiambu-kes-5-500-month-2": { title: "Bedsitters, Makongeni", description: "Installed instant shower Inbuilt wardrobes Prepaid electricity tokens", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 5,500/month", generatedDescription: "Installed instant shower Inbuilt wardrobes Prepaid electricity tokens" },
  "apartment-to-let-roysambu-roysambu-kes-20-000-month": { title: "1 bedroom", description: "- 20 minutes walk from Roysambu main stage - Good water supply - Good security - Security guard day and night - Cool serene environment - N/B only 1 unit left.", generatedTitle: "Apartment to Let in Roysambu, Roysambu  \u2014 KES 20,000/month", generatedDescription: "- 20 minutes walk from Roysambu main stage - Good water supply - Good security - Security guard day and night - Cool serene environment - N/B only 1 unit left." },
  "apartment-to-let-kahawa-west-kahawa-west-kes-25-000-month": { title: "2 bedroom", description: "- 24/7 security camera - Ample parking - 5 units left - Facing the northern bypass - 10 minutes to kahawa west main stage - Good water supply/ Borehole also available", generatedTitle: "Apartment to Let in Kahawa West, Kahawa west  \u2014 KES 25,000/month", generatedDescription: "- 24/7 security camera - Ample parking - 5 units left - Facing the northern bypass - 10 minutes to kahawa west main stage - Good water supply/ Borehole also available" },
  "apartment-to-let-2-bedrooms-2-bedrooms-kes-30-000-month": { title: "Rongai/ laiser Hill", description: "- Master ensuite apartment - Secure gated community - Comfortable family living environment - Secure compound - Ample parking - Serene environment - Three units remaining.", generatedTitle: "Apartment to Let in 2 Bedrooms, 2 bedrooms  \u2014 KES 30,000/month", generatedDescription: "- Master ensuite apartment - Secure gated community - Comfortable family living environment - Secure compound - Ample parking - Serene environment - Three units remaining." },
  "apartment-to-let-2-bedroom-2-bedroom-kes-26-000-month": { title: "MAGENCHE/ RONGAI.", description: "- Security services - Well maintained - Borehole+ county water - Parking - Master Ensuit", generatedTitle: "Apartment to Let in 2 Bedroom, 2 bedroom \u2014 KES 26,000/month", generatedDescription: "- Security services - Well maintained - Borehole+ county water - Parking - Master Ensuit" },
  "apartment-to-let-kiserian-kiserian-kes-27-000-month": { title: "2 bedroom", description: "- 24 HR Security services - Ample parking - Family friendly - 24hr water supply - Master's Ensuit", generatedTitle: "Apartment to Let in Kiserian, Kiserian  \u2014 KES 27,000/month", generatedDescription: "- 24 HR Security services - Ample parking - Family friendly - 24hr water supply - Master's Ensuit" },
  "apartment-to-let-rongai-rongai-kes-48-000-month": { title: "3 bedroom", description: "- Ample parking - kids play area - Borehole water - 24hr security - Family friendly - All ensuit", generatedTitle: "Apartment to Let in Rongai, Rongai  \u2014 KES 48,000/month", generatedDescription: "- Ample parking - kids play area - Borehole water - 24hr security - Family friendly - All ensuit" },
  "apartment-to-let-kiambu-kiambu-kes-14-000-month": { title: "1-bedroom,Gatitu", description: "Secure compound Ample parking Spacious rooms Well lit rooms Water 24/7 Prepaid electricity tokens", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 14,000/month", generatedDescription: "Secure compound Ample parking Spacious rooms Well lit rooms Water 24/7 Prepaid electricity tokens" },
  "apartment-to-let-nairobi-nairobi-kes-6-500-month": { title: "Bedsitters, Kasarani", description: "Rooms well lit Secure compound Inbuilt kitchen cabinets", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 6,500/month", generatedDescription: "Rooms well lit Secure compound Inbuilt kitchen cabinets" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-2": { title: "1 bedroom to let,Ruaka", description: "Spacious one bedroom Water 24 7 Electricity by tokens Ample parking Good security Near tarmac road", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 15,000/month", generatedDescription: "Spacious one bedroom Water 24 7 Electricity by tokens Ample parking Good security Near tarmac road" },
  "apartment-to-let-kiambu-kiambu-kes-11-000-month-2": { title: "1-bedroom,Kimbo", description: "One bedroom Closed kitchen layout Private balcony Ample parking", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 11,000/month", generatedDescription: "One bedroom Closed kitchen layout Private balcony Ample parking" },
  "apartment-to-let-rongai-rongai-kes-48-000-month-2": { title: "3 bedroom", description: "SPACIOUS 3 BEDROOMS ALL ENSUITE APARTMENT FOR RENT @48K - Ample parking+kids play area -Borehole water -24hr security -Family friendly", generatedTitle: "Apartment to Let in Rongai, Rongai  \u2014 KES 48,000/month", generatedDescription: "SPACIOUS 3 BEDROOMS ALL ENSUITE APARTMENT FOR RENT @48K - Ample parking+kids play area -Borehole water -24hr security -Family friendly" },
  "apartment-to-let-kiambu-kiambu-kes-30-000-month": { title: "2- bedroom, witeithie", description: "Natural lighting Ample parking Modern kitchen Spacious bedrooms", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 30,000/month", generatedDescription: "Natural lighting Ample parking Modern kitchen Spacious bedrooms" },
  "apartment-to-let-kiambu-kiambu-kes-13-500-month": { title: "1- bedroom,Juja", description: "Water 24/7 Inbuilt kitchen cabinets Ample parking Spacious rooms", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 13,500/month", generatedDescription: "Water 24/7 Inbuilt kitchen cabinets Ample parking Spacious rooms" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month": { title: "1 bedroom to let, Githurai 44", description: "Inbuilt kitchen cabinets Water 24 7 Security Ample parking Wifi connection cables within reach", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "Inbuilt kitchen cabinets Water 24 7 Security Ample parking Wifi connection cables within reach" },
  "apartment-to-let-nairobi-nairobi-kes-5-000-month": { title: "Single room to let, Githurai 44", description: "Prepaid tokens In a secure place Water throughout Natural light Tiled floor", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 5,000/month", generatedDescription: "Prepaid tokens In a secure place Water throughout Natural light Tiled floor" },
  "apartment-to-let-nairobi-nairobi-kes-40-000-month": { title: "3 bedroom modern stand alone, Kahawa west", description: "Renovation going on Ample parking Tight security Very modern Water 24/7 Gated community", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 40,000/month", generatedDescription: "Renovation going on Ample parking Tight security Very modern Water 24/7 Gated community" },
  "house-for-sale-nairobi-nairobi-kes-37-000-000": { title: "4 bedroom villas for sale, Runda Paradise", description: "4 Spacious all ensuite bedrooms Servant quater Modern design and quality finishes Spacious living area Ample parking Back up generator", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 37,000,000", generatedDescription: "4 Spacious all ensuite bedrooms Servant quater Modern design and quality finishes Spacious living area Ample parking Back up generator" },
  "house-to-let-nairobi-nairobi-kes-450-000-month": { title: "4 bedroom to let, Kitisuru", description: "Private swimming pool Full power back up Family/TV room Beautiful and well maintained garden Secured gated community", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 450,000/month", generatedDescription: "Private swimming pool Full power back up Family/TV room Beautiful and well maintained garden Secured gated community" },
  "house-to-let-nairobi-nairobi-kes-200-000-month": { title: "4 bedroom to let,Thome estate", description: "4 bedroom 1 ensuite bedroom downstairs Spacious master ensuite upstairs 2 bedroom sharing a bathroom Family and TV room Office Spacious garden", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 200,000/month", generatedDescription: "4 bedroom 1 ensuite bedroom downstairs Spacious master ensuite upstairs 2 bedroom sharing a bathroom Family and TV room Office Spacious garden" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-4": { title: "Bedsitter to let, Kahawa west", description: "Water 24 7 Ample parking Installed instant shower Clean compound It's an extension from the main house", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 10,000/month", generatedDescription: "Water 24 7 Ample parking Installed instant shower Clean compound It's an extension from the main house" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-2": { title: "1 bedroom to let, Kahawa west", description: "Secure compound Ample parking Water 24 7 Inbuilt kitchen cabinets Installed instant shower Clean compound", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "Secure compound Ample parking Water 24 7 Inbuilt kitchen cabinets Installed instant shower Clean compound" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-3": { title: "1 bedroom to let,Kahawa west", description: "Own compound Secure compound Ample parking Availability of water 24 7 Inbuilt kitchen cabinets Installed instant shower", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "Own compound Secure compound Ample parking Availability of water 24 7 Inbuilt kitchen cabinets Installed instant shower" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-2": { title: "4 bedroom house for sale, lower Kabete", description: "Carbo paved driveway Rooftop terrance Borehole Ample parking Electric perimeter wall Cctv with manned gate", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 20,000,000", generatedDescription: "Carbo paved driveway Rooftop terrance Borehole Ample parking Electric perimeter wall Cctv with manned gate" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-3": { title: "4 bedroom house,Rimpa,Ongata Rongai", description: "4 bedroom all ensuite Gated community Spacious family room and dining area Security", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 20,000,000", generatedDescription: "4 bedroom all ensuite Gated community Spacious family room and dining area Security" },
  "house-for-sale-nairobi-nairobi-kes-9-000-000": { title: "3 bedroom house,matasia, Ngong", description: "All bedroom Master ensuite Self contained SQ Fitted kitchen Ample parking space Spacious living and dining area Secured gated community", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 9,000,000", generatedDescription: "All bedroom Master ensuite Self contained SQ Fitted kitchen Ample parking space Spacious living and dining area Secured gated community" },
  "house-for-sale-nairobi-nairobi-kes-10-000-000": { title: "3 bedroom house for sale, kiserian", description: "Located in a secure gated community 3 spacious bedrooms 2 bedroom ensuite Secure and family friendly environment", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 10,000,000", generatedDescription: "Located in a secure gated community 3 spacious bedrooms 2 bedroom ensuite Secure and family friendly environment" },
  "apartment-to-let-witeithie-witeithie-kes-25-000-month": { title: "2-bedroom, witeithie", description: "Secure compound Ample parking Water 24/7 Inbuilt kitchen cabinets Installed instant shower Master ensuite", generatedTitle: "Apartment to Let in Witeithie, Witeithie  \u2014 KES 25,000/month", generatedDescription: "Secure compound Ample parking Water 24/7 Inbuilt kitchen cabinets Installed instant shower Master ensuite" },
  "house-for-sale-nairobi-nairobi-kes-12-000-000": { title: "4-bedroom, Joska", description: "4-bedroom all en-suite Closed fitted kitchen Guest cloakroom Garden Ample parking 24hrs security", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 12,000,000", generatedDescription: "4-bedroom all en-suite Closed fitted kitchen Guest cloakroom Garden Ample parking 24hrs security" },
  "apartment-to-let-nairobi-nairobi-kes-165-000-month": { title: "3-bedrooms, Kileleshwa", description: "3-bedrooms all en-suite Closed fitted kitchen Pantry Laundry area Guest cloakroom Balconies Ample parking 24hrs security", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 165,000/month", generatedDescription: "3-bedrooms all en-suite Closed fitted kitchen Pantry Laundry area Guest cloakroom Balconies Ample parking 24hrs security" },
  "apartment-to-let-kiambu-kiambu-kes-10-000-month": { title: "1-bedroom, witeithie", description: "Spacious bedroom Prepaid token Water supply throughout Ample parking Tight security", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 10,000/month", generatedDescription: "Spacious bedroom Prepaid token Water supply throughout Ample parking Tight security" },
  "apartment-to-let-nairobi-nairobi-kes-235-000-month": { title: "2-bedroom, Westlands", description: "2-bedroom all en-suite Guest cloakroom Fully fitted kitchen Balcony", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 235,000/month", generatedDescription: "2-bedroom all en-suite Guest cloakroom Fully fitted kitchen Balcony" },
  "house-for-sale-nairobi-nairobi-kes-50-000-000": { title: "4-bedroom, Lavington", description: "4-bedroom all en-suite Closed fitted kitchen Garden Parking", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 50,000,000", generatedDescription: "4-bedroom all en-suite Closed fitted kitchen Garden Parking" },
  "house-for-sale-nairobi-nairobi-kes-21-000-000": { title: "5- Bedroom for sale Utawala, Kinka", description: "5 bedroom,2 ensuite Own compound,gated court Gym space on the terrace Cabro parking Modern finish and fittings", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 21,000,000", generatedDescription: "5 bedroom,2 ensuite Own compound,gated court Gym space on the terrace Cabro parking Modern finish and fittings" },
  "house-to-let-nairobi-nairobi-kes-100-000-month": { title: "4 bedroom to let,Ruiru", description: "Spacious bedroom all ensuite Has a study room SQ Gated community A few meters from eastern bypass Cabro compound", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 100,000/month", generatedDescription: "Spacious bedroom all ensuite Has a study room SQ Gated community A few meters from eastern bypass Cabro compound" },
  "house-to-let-nairobi-nairobi-kes-150-000-month": { title: "5 bedroom house to let,Ruiru,Kamakis", description: "All bedroom ensuite Spacious family home Own compound Only 100 meters from tarmac Located in serene and secure neighborhood", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 150,000/month", generatedDescription: "All bedroom ensuite Spacious family home Own compound Only 100 meters from tarmac Located in serene and secure neighborhood" },
  "house-for-sale-kiambu-kiambu-kes-125-000-000": { title: "4-bedroom, Ruiru", description: "4-bedroom all en-suite DSQ Sitting on 1/4 an acre Fitted kitchen Family rooms", generatedTitle: "House for Sale in Kiambu, Kiambu  \u2014 KES 125,000,000", generatedDescription: "4-bedroom all en-suite DSQ Sitting on 1/4 an acre Fitted kitchen Family rooms" },
  "house-for-sale-kiambu-kiambu-kes-13-800-000": { title: "3-bedrooms, Kenyatta road", description: "3-bedrooms all en-suite DSQ Fitted kitchen Parking lot Gated community", generatedTitle: "House for Sale in Kiambu, Kiambu  \u2014 KES 13,800,000", generatedDescription: "3-bedrooms all en-suite DSQ Fitted kitchen Parking lot Gated community" },
  "house-for-sale-nairobi-nairobi-kes-190-000-000": { title: "5-bedroom, Karen", description: "5-bedroom all en-suite 2 sq Sitting on 1/2 an acre 2 family room Fully fitted kitchen Gazebo", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 190,000,000", generatedDescription: "5-bedroom all en-suite 2 sq Sitting on 1/2 an acre 2 family room Fully fitted kitchen Gazebo" },
  "house-for-sale-kiambu-kiambu-kes-6-850-000": { title: "3-bedrooms, Kimbo", description: "Sitting on 40 by 60 Gated community of 3 units Fitted kitchen Ample parking Ready tittle deed 3-bedrooms", generatedTitle: "House for Sale in Kiambu, Kiambu  \u2014 KES 6,850,000", generatedDescription: "Sitting on 40 by 60 Gated community of 3 units Fitted kitchen Ample parking Ready tittle deed 3-bedrooms" },
  "house-to-let-nairobi-nairobi-kes-100-000-month-2": { title: "3 bedroom masionette,Langata", description: "Own gate in gated community Secure Huge garden Separate living room and dining area Kids friendly Water 24 7", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 100,000/month", generatedDescription: "Own gate in gated community Secure Huge garden Separate living room and dining area Kids friendly Water 24 7" },
  "house-to-let-nairobi-nairobi-kes-80-000-month": { title: "3 bedroom masionette to let, Langata", description: "In a gated community In a compound of 3 units Water 24/7 Kids friendly With a small garden", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 80,000/month", generatedDescription: "In a gated community In a compound of 3 units Water 24/7 Kids friendly With a small garden" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-5": { title: "Bedsitter to let,Umoja Peacock", description: "It's an extension from the main house It's self contained Ample parking Wifi network available A compound of a few Gated community Throughout water", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 10,000/month", generatedDescription: "It's an extension from the main house It's self contained Ample parking Wifi network available A compound of a few Gated community Throughout water" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-6": { title: "Bedsitter to let, Umoja Peacock", description: "Water 24/7 Security Wifi connection available Very spacious", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 10,000/month", generatedDescription: "Water 24/7 Security Wifi connection available Very spacious" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-4": { title: "Bedsitter to let, Buruburu", description: "Secure compound Ample parking Availability of water 24/7 Installed instant shower Clean compound", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "Secure compound Ample parking Availability of water 24/7 Installed instant shower Clean compound" },
  "apartment-to-let-nairobi-nairobi-kes-55-000-month": { title: "3 bedroom to let, buruburu", description: "With own compound Located in buruburu phase 4 Two toilets Two bathrooms Good lighting with water throughout Gated with children friendly environment", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 55,000/month", generatedDescription: "With own compound Located in buruburu phase 4 Two toilets Two bathrooms Good lighting with water throughout Gated with children friendly environment" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month": { title: "2 bedroom house to let, Utawala", description: "Master ensuite Open kitchen Walking distance from stage Spacious balcony Secure", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 35,000/month", generatedDescription: "Master ensuite Open kitchen Walking distance from stage Spacious balcony Secure" },
  "apartment-to-let-nairobi-nairobi-kes-17-000-month-2": { title: "1 bedroom to let, Utawala", description: "Water 24 7 Electricity by tokens High security Easy to access main road Wifi cables within", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 17,000/month", generatedDescription: "Water 24 7 Electricity by tokens High security Easy to access main road Wifi cables within" },
  "apartment-to-let-kiambu-kiambu-kes-7-000-month": { title: "Bedsitter, Thika", description: "Spacious unit Inbuilt wardrobes Water supply", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 7,000/month", generatedDescription: "Spacious unit Inbuilt wardrobes Water supply" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-5": { title: "1-bedroom, Kasarani", description: "Inbuilt wardrobes Clean water supply Spacious unit Pre-paid electricity meters Installed instant shower", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "Inbuilt wardrobes Clean water supply Spacious unit Pre-paid electricity meters Installed instant shower" },
  "apartment-to-let-nairobi-nairobi-kes-60-000-month": { title: "3-bedrooms, Waiyaki way", description: "3-bedrooms unit 2 bathroom with master en-suite Ample parking space 24/7 security", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 60,000/month", generatedDescription: "3-bedrooms unit 2 bathroom with master en-suite Ample parking space 24/7 security" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-6": { title: "1-bedroom, Waiyaki way", description: "1-bedroom spacious unit Parking space", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "1-bedroom spacious unit Parking space" },
  "apartment-to-let-kisii-kisii-kes-5-000-month": { title: "Bedsitters for rent at minyinkwa kisii", description: "Bedsitters for rent at minyinkwa kisii, electricity and water available, conducive environment", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 5,000/month", generatedDescription: "Bedsitters for rent at minyinkwa kisii, electricity and water available, conducive environment" },
  "apartment-to-let-nairobi-nairobi-kes-16-000-month": { title: "Unfinished studio apartment to let, Kiambu road", description: "Has modern finishes Lifts Easy to commute until late hours 5 minutes walk to quickmat supermarket Wifi ready Cctv surveillance cameras", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 16,000/month", generatedDescription: "Has modern finishes Lifts Easy to commute until late hours 5 minutes walk to quickmat supermarket Wifi ready Cctv surveillance cameras" },
  "apartment-to-let-nairobi-nairobi-kes-60-000-month-2": { title: "2 bedroom to let,Muthiga", description: "2 spacious bedrooms Master ensuite Modern,high quality finishes Well lit and spacious living space Private balcony Ample parking", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 60,000/month", generatedDescription: "2 spacious bedrooms Master ensuite Modern,high quality finishes Well lit and spacious living space Private balcony Ample parking" },
  "house-to-let-nairobi-nairobi-kes-500-000-month": { title: "6 bedroom to let,Karen", description: "6 spacious ensuite bedroom Sitting on a 3 acre land 2 self contained DSQS Doubt garage Spacious living area and dining area Secured gated community Reliable water supply and back up systems", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 500,000/month", generatedDescription: "6 spacious ensuite bedroom Sitting on a 3 acre land 2 self contained DSQS Doubt garage Spacious living area and dining area Secured gated community Reliable water supply and back up systems" },
  "apartment-to-let-nairobi-nairobi-kes-100-000-month": { title: "5 bedroom house to let, utawala", description: "5 bedroom Master ensuite Gated community Ample parking space Clean and reliable water supply High speed internet", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 100,000/month", generatedDescription: "5 bedroom Master ensuite Gated community Ample parking space Clean and reliable water supply High speed internet" },
  "house-for-sale-nairobi-nairobi-kes-8-500-000": { title: "3 bedroom bungalow for sale, kitengela", description: "Hidden roof modern design Spacious living with modern light and chandeliers Perimeter wall with razer wire for maximum security Sliding gate Dedicated washing area", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 8,500,000", generatedDescription: "Hidden roof modern design Spacious living with modern light and chandeliers Perimeter wall with razer wire for maximum security Sliding gate Dedicated washing area" },
  "apartment-to-let-kiambu-kiambu-kes-26-000-month": { title: "1 bedroom", description: "1: Pay for water every month 2: 10 min from main stage 3: Good security 4: Ample parking 5: pay for trash 200 every month", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 26,000/month", generatedDescription: "1: Pay for water every month 2: 10 min from main stage 3: Good security 4: Ample parking 5: pay for trash 200 every month" },
  "house-to-let-kiambu-kiambu-kes-85-000-month": { title: "5 bedroom", description: "Spacious living room All ensuit bedroom Reliable water supply Security camera Kitchen garden", generatedTitle: "House to Let in Kiambu, Kiambu  \u2014 KES 85,000/month", generatedDescription: "Spacious living room All ensuit bedroom Reliable water supply Security camera Kitchen garden" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-4": { title: "3 bedroom for sale, syokimau", description: "Spacious 3 bedroom all ensuite Self contained SQs Manned security Gated community with a few units Cctv", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 20,000,000", generatedDescription: "Spacious 3 bedroom all ensuite Self contained SQs Manned security Gated community with a few units Cctv" },
  "apartment-for-sale-nairobi-nairobi-kes-15-000-000": { title: "2 bedroom apartment for sale, Windsor Ridgeways", description: "Modern spacious apartments in a prestigious area Offering contemporary finishing, excellent aminities and flexible payment plan Master ensuite", generatedTitle: "Apartment for Sale in Nairobi, Nairobi  \u2014 KES 15,000,000", generatedDescription: "Modern spacious apartments in a prestigious area Offering contemporary finishing, excellent aminities and flexible payment plan Master ensuite" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000": { title: "4 bedroom house for sale,Ruiru, Mugutha", description: "4 bedroom plus DSQ All bedroom ensuite Spacious family room Modern and elegant finishes Ideal for family looking for comfort and privacy", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 30,000,000", generatedDescription: "4 bedroom plus DSQ All bedroom ensuite Spacious family room Modern and elegant finishes Ideal for family looking for comfort and privacy" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000-2": { title: "Ultra Modern Villa,Ngong Oloolua", description: "4 Spacious bedroom all ensuite DSQ for additional accomodation Set on 50*100 plot Ready title deed Manned security at the entrance", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 30,000,000", generatedDescription: "4 Spacious bedroom all ensuite DSQ for additional accomodation Set on 50*100 plot Ready title deed Manned security at the entrance" },
  "house-to-let-nairobi-nairobi-kes-250-000-month-2": { title: "7 bedroom stand alone house to let, langata", description: "In a secured gated community Has 7 bedrooms,most with balconies Private roof terrace Well kept garden Parking for 3 cars Cctv secured gate", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 250,000/month", generatedDescription: "In a secured gated community Has 7 bedrooms,most with balconies Private roof terrace Well kept garden Parking for 3 cars Cctv secured gate" },
  "apartment-to-let-nairobi-nairobi-kes-90-000-month": { title: "4 bedroom to let, langata", description: "Location near interlink road Spacious lounge Closed plan kitchen Pantry Ample parking Secured gated community", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 90,000/month", generatedDescription: "Location near interlink road Spacious lounge Closed plan kitchen Pantry Ample parking Secured gated community" },
  "house-for-sale-nairobi-nairobi-kes-120-000-000": { title: "4 bedroom family home,Runda", description: "4 Spacious 4 bedroom all ensuite Bright and cozy family room Self contained DSQ Well manicured garden Secure and quiet neighborhood", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 120,000,000", generatedDescription: "4 Spacious 4 bedroom all ensuite Bright and cozy family room Self contained DSQ Well manicured garden Secure and quiet neighborhood" },
  "house-for-sale-nairobi-nairobi-kes-45-000-000": { title: "5 bedroom all ensuite, Kikuyu ,Ndeiya", description: "5 bedroom all ensuite 2 bedroom dsq plus 1 bedroom cabin Sits on 1/4 acre Ready for occupation Electric perimeter wall Rooftop terrance", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 45,000,000", generatedDescription: "5 bedroom all ensuite 2 bedroom dsq plus 1 bedroom cabin Sits on 1/4 acre Ready for occupation Electric perimeter wall Rooftop terrance" },
  "apartment-to-let-kisii-kisii-kes-2-500-month": { title: "Airbnb at gesonso kisii", description: "Air bnb at gesonso kisii,ample parking, security, equiped kitchen, electricity and WiFi available", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 2,500/month", generatedDescription: "Air bnb at gesonso kisii,ample parking, security, equiped kitchen, electricity and WiFi available" },
  "house-for-sale-nairobi-nairobi-kes-350-000-000": { title: "4 bedroom house for sale,Runda", description: "Set on 1/2 an acre of lush land All bedroom ensuite with modern aesthetic Spacious living room Closed fitted kitchen with ample storage and pantries Laundry area for added conveniences Remote controlled gate Lockable garage for secure parking", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 350,000,000", generatedDescription: "Set on 1/2 an acre of lush land All bedroom ensuite with modern aesthetic Spacious living room Closed fitted kitchen with ample storage and pantries Laundry area for added conveniences Remote controlled gate Lockable garage for secure parking" },
  "house-for-sale-nairobi-nairobi-kes-15-000-000-2": { title: "4 bedroom all ensuite,Gikambura,kikuyu", description: "4 Spacious bedroom all ensuite Spacious and beautiful lounge Spacious kitchen plus pantries Dedicated laundry area Private garden area Ample parking bay Secure gated estate", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 15,000,000", generatedDescription: "4 Spacious bedroom all ensuite Spacious and beautiful lounge Spacious kitchen plus pantries Dedicated laundry area Private garden area Ample parking bay Secure gated estate" },
  "house-for-sale-nairobi-nairobi-kes-25-000-000": { title: "4 bedroom flat roof house plus roof terrace, kitengela", description: "4 Spacious bedroom Fitted modern kitchen with sleek cabinetry Expansive living and dining area Private roof terrace Electric sliding gate Sitting on a 50 by 100 plot", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 25,000,000", generatedDescription: "4 Spacious bedroom Fitted modern kitchen with sleek cabinetry Expansive living and dining area Private roof terrace Electric sliding gate Sitting on a 50 by 100 plot" },
  "house-for-sale-nairobi-nairobi-kes-15-000-000-3": { title: "3 bedroom all ensuite plus DSQ, Kitengela", description: "3 spacious bedrooms all ensuite Bright and airy living room with a separate dining area Borehole water supply with adequate water Located near social amenities like kitengela mall and Naivas supermarket", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 15,000,000", generatedDescription: "3 spacious bedrooms all ensuite Bright and airy living room with a separate dining area Borehole water supply with adequate water Located near social amenities like kitengela mall and Naivas supermarket" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month": { title: "2 Bedroom, UTAWALA TRADE CENTER AND SUITES", description: "Spacious lounge, bedroom and kitchen with balcony, ample parking, manicured garden with kids play area.", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 25,000/month", generatedDescription: "Spacious lounge, bedroom and kitchen with balcony, ample parking, manicured garden with kids play area." },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month-2": { title: "3 Bedroom, UTAWALA TRADE CENTER AND SUITES", description: "3 Bedroom Apartment, with gated balcony, secure parking, garden & kids' play area, quiet neighborhood.", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 35,000/month", generatedDescription: "3 Bedroom Apartment, with gated balcony, secure parking, garden & kids' play area, quiet neighborhood." },
  "house-for-sale-nairobi-nairobi-kes-30-000-000-3": { title: "4 bedroom all ensuite, Ruiru", description: "4 bedroom all ensuite plus DSQ Elegant living room Modern kitchen with pantries Gated community Sitting on a 50 by 100 plot", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 30,000,000", generatedDescription: "4 bedroom all ensuite plus DSQ Elegant living room Modern kitchen with pantries Gated community Sitting on a 50 by 100 plot" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000-4": { title: "4 bedroom all ensuite,Ruiru", description: "Brand New build contemporary design with elegant modern finishes 4 Spacious bedroom all ensuite Grand living room with large windows and modern lighting Stylish kitchen with pantries High quality finishes Beautiful landscaped compound", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 30,000,000", generatedDescription: "Brand New build contemporary design with elegant modern finishes 4 Spacious bedroom all ensuite Grand living room with large windows and modern lighting Stylish kitchen with pantries High quality finishes Beautiful landscaped compound" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-7": { title: "Spacious bedsitter to let, buruburu", description: "Secure compound Ample parking Water throughout Electricity by tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "Secure compound Ample parking Water throughout Electricity by tokens" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month-3": { title: "3 bedroom to let, buruburu", description: "Secure compound Ample parking Water available 24 7 Inbuilt kitchen cabinets Installed instant shower", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 35,000/month", generatedDescription: "Secure compound Ample parking Water available 24 7 Inbuilt kitchen cabinets Installed instant shower" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-2": { title: "1 bedroom extension to let,Utawala", description: "Own compound Secured gated community Tarmac road access Quite and family friendly environment", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 25,000/month", generatedDescription: "Own compound Secured gated community Tarmac road access Quite and family friendly environment" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-7": { title: "Bedsitter to let, buruburu", description: "Spacious and modern Water throughout Hot shower Close to road Natural light", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 10,000/month", generatedDescription: "Spacious and modern Water throughout Hot shower Close to road Natural light" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-3": { title: "3 bedroom house to let,Joska", description: "Electricity token Own meter Spacious parking Tight security Borehole water supply", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 25,000/month", generatedDescription: "Electricity token Own meter Spacious parking Tight security Borehole water supply" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-8": { title: "1 bedroom to let, Kayole Junction", description: "Good security Water 24 7 Electricity by tokens Wifi cables on set", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "Good security Water 24 7 Electricity by tokens Wifi cables on set" },
  "apartment-to-let-nairobi-nairobi-kes-16-000-month-2": { title: "1 bedroom,Umoja peacock", description: "In a gated unit With manned security Water throughout Wifi connection available on site Near Umoja market", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 16,000/month", generatedDescription: "In a gated unit With manned security Water throughout Wifi connection available on site Near Umoja market" },
  "apartment-to-let-nairobi-nairobi-kes-16-000-month-3": { title: "1 bedroom to let,Umoja Peacock", description: "Spacious and modern with own balcony Water throughout Manned security Gated community Natural light Inbuilt wardrobe", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 16,000/month", generatedDescription: "Spacious and modern with own balcony Water throughout Manned security Gated community Natural light Inbuilt wardrobe" },
  "apartment-to-let-nairobi-nairobi-kes-9-500-month": { title: "Spacious modern bedsitter, Umoja", description: "Ample parking Wifi connection on site Water 24/7 Gated community Electricity is by postpaid tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 9,500/month", generatedDescription: "Ample parking Wifi connection on site Water 24/7 Gated community Electricity is by postpaid tokens" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-3": { title: "Spacious 1 bedroom, Umoja innercore", description: "Gated community Wifi connection available Water 24/7 Ample parking Electricity is prepaid tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 15,000/month", generatedDescription: "Gated community Wifi connection available Water 24/7 Ample parking Electricity is prepaid tokens" },
  "apartment-to-let-nairobi-nairobi-kes-60-000-month-3": { title: "3 bedroom all ensuite apartment to let, syokimau", description: "Spacious rooms with spacious living area, dining space and kitchen All master ensuite with natural light All social amenities available Has gym Manned security", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 60,000/month", generatedDescription: "Spacious rooms with spacious living area, dining space and kitchen All master ensuite with natural light All social amenities available Has gym Manned security" },
  "house-to-let-nairobi-nairobi-kes-150-000-month-2": { title: "4 bedroom all ensuite to let, Syokimau", description: "Sitting on a 1/8 Acre plot Spacious living and dining area Semi open plan fitted kitchen Guest bedroom downstairs Pantry and backyard Master bedroom ensuite Underground water storage", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 150,000/month", generatedDescription: "Sitting on a 1/8 Acre plot Spacious living and dining area Semi open plan fitted kitchen Guest bedroom downstairs Pantry and backyard Master bedroom ensuite Underground water storage" },
  "house-to-let-nairobi-nairobi-kes-585-000-month": { title: "3-bedrooms, Kitisuru", description: "3-bedrooms all en-suite DSQ Swimming pool Gated community", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 585,000/month", generatedDescription: "3-bedrooms all en-suite DSQ Swimming pool Gated community" },
  "house-for-sale-nairobi-nairobi-kes-150-000-000": { title: "5-bedroom, Runda", description: "5-bedroom all en-suite Heated swimming pool Fully fitted kitchen Home office Family room 1/4 plot of land Gated community Staff quarter", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 150,000,000", generatedDescription: "5-bedroom all en-suite Heated swimming pool Fully fitted kitchen Home office Family room 1/4 plot of land Gated community Staff quarter" },
  "house-to-let-nairobi-nairobi-kes-420-000-month": { title: "4 bedroom house to let, Kitisuru", description: "4 Spacious all ensuite bedrooms Detached staff quarter Elegant living room Luxury master ensuite with a jacuzzi and walk through closet Family lounge upstairs", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 420,000/month", generatedDescription: "4 Spacious all ensuite bedrooms Detached staff quarter Elegant living room Luxury master ensuite with a jacuzzi and walk through closet Family lounge upstairs" },
  "house-to-let-nairobi-nairobi-kes-500-000-month-2": { title: "4 bedroom to let,Runda", description: "Nestled with a gated compound in prestigious Runda Cozy lounge with fireplace Separate dining area Fully fitted kitchen Dedicated home office /study Spacious upstairs family room", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 500,000/month", generatedDescription: "Nestled with a gated compound in prestigious Runda Cozy lounge with fireplace Separate dining area Fully fitted kitchen Dedicated home office /study Spacious upstairs family room" },
  "apartment-to-let-nairobi-nairobi-kes-18-000-month-2": { title: "1-bedroom, South C", description: "1-bedroom spacious unit Inbuilt wardrobes Clean water supply Ample parking space", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 18,000/month", generatedDescription: "1-bedroom spacious unit Inbuilt wardrobes Clean water supply Ample parking space" },
  "apartment-to-let-kiambu-kiambu-kes-15-000-month": { title: "1-bedroom, Wangige", description: "1-bedroom spacious unit Ample parking Clean water supply Inbuilt wardrobes", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 15,000/month", generatedDescription: "1-bedroom spacious unit Ample parking Clean water supply Inbuilt wardrobes" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month": { title: "1-bedroom, Lang'ata", description: "1-bedroom Spacious unit Ample parking Clean water supply", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 20,000/month", generatedDescription: "1-bedroom Spacious unit Ample parking Clean water supply" },
  "apartment-to-let-eldoret-eldoret-kes-6-000-month": { title: "Eldoret, Bedsitter", description: "Spacious unit Clean water supply Inbuilt wardrobes", generatedTitle: "Apartment to Let in Eldoret, Eldoret \u2014 KES 6,000/month", generatedDescription: "Spacious unit Clean water supply Inbuilt wardrobes" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-4": { title: "Bedsitter Karen", description: "Spacious unit Bedsitter Clean water supply", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 15,000/month", generatedDescription: "Spacious unit Bedsitter Clean water supply" },
  "apartment-to-let-nyahururu-nyahururu-kes-30-000-month": { title: "3-bedrooms, Nyahururu", description: "3-bedrooms Spacious unit Clean water supply Ample parking space", generatedTitle: "Apartment to Let in Nyahururu, Nyahururu \u2014 KES 30,000/month", generatedDescription: "3-bedrooms Spacious unit Clean water supply Ample parking space" },
  "house-for-sale-nairobi-nairobi-kes-21-000-000-2": { title: "4 bedroom all ensuite,Nkoroi Ongata Rongai", description: "4 spacious bedrooms all ensuite Detached DSQ Elegant, modern architectural design Premium contemporary design Sitting on a 50 by 100 plot Ample parking and spacious compound All social amenities available", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 21,000,000", generatedDescription: "4 spacious bedrooms all ensuite Detached DSQ Elegant, modern architectural design Premium contemporary design Sitting on a 50 by 100 plot Ample parking and spacious compound All social amenities available" },
  "house-for-sale-nairobi-nairobi-kes-27-000-000": { title: "4 bedroom all ensuite, Kamakis, Ruiru", description: "Brand New build contemporary design with elegant modern finishes 4 spacious bedrooms all ensuite Grand living room with large windows and modern lighting Stylish kitchen with pantry High quality finishes", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 27,000,000", generatedDescription: "Brand New build contemporary design with elegant modern finishes 4 spacious bedrooms all ensuite Grand living room with large windows and modern lighting Stylish kitchen with pantry High quality finishes" },
  "apartment-to-let-nairobi-nairobi-kes-7-500-month-2": { title: "Bedsitter, Donholm", description: "Bedsitter Spacious unit Clean water supply Inbuilt wardrobes", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 7,500/month", generatedDescription: "Bedsitter Spacious unit Clean water supply Inbuilt wardrobes" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-2": { title: "1-bedroom, Nairobi west", description: "1-bedroom Spacious unit Clean water supply In build wardrobes Ample parking", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 20,000/month", generatedDescription: "1-bedroom Spacious unit Clean water supply In build wardrobes Ample parking" },
  "apartment-to-let-naivasha-naivasha-kes-32-000-month": { title: "2 Bedroom", description: "Spacious living room Balcony Laundry area Master ensuite", generatedTitle: "Apartment to Let in Naivasha, Naivasha  \u2014 KES 32,000/month", generatedDescription: "Spacious living room Balcony Laundry area Master ensuite" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month-4": { title: "2 bedroom house to let, Utawala", description: "Spacious bedroom and living area Separate bathroom and toilet Easy access by tarmac road Convenient location close to amenities and public transport", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 35,000/month", generatedDescription: "Spacious bedroom and living area Separate bathroom and toilet Easy access by tarmac road Convenient location close to amenities and public transport" },
  "apartment-to-let-nairobi-nairobi-kes-22-000-month": { title: "1 bedroom to let, Utawala", description: "1 bedroom to let Gated and secure community Separate indoor toilet and bathroom Private balcony Ample parking available", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 22,000/month", generatedDescription: "1 bedroom to let Gated and secure community Separate indoor toilet and bathroom Private balcony Ample parking available" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-3": { title: "2 bedroom to let,Umoja 2", description: "2 bedroom to let,water 24/7 Security Ample parking Electricity by tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 20,000/month", generatedDescription: "2 bedroom to let,water 24/7 Security Ample parking Electricity by tokens" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-5": { title: "1 bedroom house,Umoja", description: "1 bedroom house available in Umoja 1 near market With 24/7 water Manned security Electricity by tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 15,000/month", generatedDescription: "1 bedroom house available in Umoja 1 near market With 24/7 water Manned security Electricity by tokens" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-4": { title: "3 bedrooms", description: "Spacious rooms Ample parking Water 24/7", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 25,000/month", generatedDescription: "Spacious rooms Ample parking Water 24/7" },
  "apartment-for-sale-nairobi-nairobi-kes-70-000-000": { title: "Luxury 6 bedroom duplex apartment for sale, Kilimani", description: "Size 446 SQM All ensuite Family room Two kitchens Gym Swimming pool Children play ground", generatedTitle: "Apartment for Sale in Nairobi, Nairobi  \u2014 KES 70,000,000", generatedDescription: "Size 446 SQM All ensuite Family room Two kitchens Gym Swimming pool Children play ground" },
  "house-for-sale-nairobi-nairobi-kes-25-000-000-2": { title: "5 bedroom masionette, Royal green villa,Kikuyu", description: "Gated community Spacious lodge and dining Kitchen with pantries Build in wardrobe Car park and back yard Carbo paved driveways", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 25,000,000", generatedDescription: "Gated community Spacious lodge and dining Kitchen with pantries Build in wardrobe Car park and back yard Carbo paved driveways" },
  "apartment-to-let-nairobi-nairobi-kes-6-500-month-2": { title: "Bedsitter to let, Githurai 45", description: "Spacious bedsitter to let Electricity by tokens Ample parking Water 24/7", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 6,500/month", generatedDescription: "Spacious bedsitter to let Electricity by tokens Ample parking Water 24/7" },
  "apartment-to-let-nairobi-nairobi-kes-14-000-month-2": { title: "1 bedroom to let, mwiki Kasarani", description: "Spacious one bedroom to let Water available 24/7 Wifi cables accessible Parking No viewing fee", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 14,000/month", generatedDescription: "Spacious one bedroom to let Water available 24/7 Wifi cables accessible Parking No viewing fee" },
  "apartment-to-let-nairobi-nairobi-kes-120-000-month": { title: "3 bedroom apartments to let, syokimau", description: "Master ensuite, ample parking Pets allowed Equipped gym Swimming pool Children playing area Back up generator Cctv surveillance Community shop", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 120,000/month", generatedDescription: "Master ensuite, ample parking Pets allowed Equipped gym Swimming pool Children playing area Back up generator Cctv surveillance Community shop" },
  "house-for-sale-nairobi-nairobi-kes-100-000-000": { title: "5 bedroom house for sale, Kitisuru", description: "5 bedroom all ensuite spacious and elegant designed 2 fireplaces Solar powered home Solar heated water with overhead storage tanks", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 100,000,000", generatedDescription: "5 bedroom all ensuite spacious and elegant designed 2 fireplaces Solar powered home Solar heated water with overhead storage tanks" },
  "house-to-let-nairobi-nairobi-kes-250-000-month-3": { title: "4 bedroom all ensuite to let, kitisuru", description: "It's located in high end with top security International schools nearby In a gated community Magnificent interior finishing Best modern kitchen All bedroom ensuite", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 250,000/month", generatedDescription: "It's located in high end with top security International schools nearby In a gated community Magnificent interior finishing Best modern kitchen All bedroom ensuite" },
  "house-to-let-nairobi-nairobi-kes-20-000-month": { title: "2 BEDROOMS TO LET UTAWALA-AIRWAYS", description: "2 Spacious Bedrooms Comfortable living room Modern Kitchen Clean Bathroom 24/7 Water Supply Ample Parking Secure Environment", generatedTitle: "House to Let in Nairobi, NAIROBI  \u2014 KES 20,000/month", generatedDescription: "2 Spacious Bedrooms Comfortable living room Modern Kitchen Clean Bathroom 24/7 Water Supply Ample Parking Secure Environment" },
  "apartment-to-let-nairobi-nairobi-kes-14-000-month-3": { title: "One bedroom to let Utawala, Shooters", description: "3 Minutes walk to main road Shooters stage water available 24/7", generatedTitle: "Apartment to Let in Nairobi, NAIROBI  \u2014 KES 14,000/month", generatedDescription: "3 Minutes walk to main road Shooters stage water available 24/7" },
  "house-for-sale-kiambu-kiambu-kes-25-000-000": { title: "3-bedroom, Ruiru Mugutha", description: "3-bedrooms all en-suite Sitted on a 40 by 80 plot Serene neighborhood", generatedTitle: "House for Sale in Kiambu, Kiambu  \u2014 KES 25,000,000", generatedDescription: "3-bedrooms all en-suite Sitted on a 40 by 80 plot Serene neighborhood" },
  "house-to-let-kiambu-kiambu-kes-250-000-month": { title: "4-bedroom, Ruiru Mugutha", description: "4-bedroom all en-suite Spacious Ample parking space", generatedTitle: "House to Let in Kiambu, Kiambu  \u2014 KES 250,000/month", generatedDescription: "4-bedroom all en-suite Spacious Ample parking space" },
  "house-to-let-nairobi-nairobi-kes-15-000-month": { title: "1 BEDROOM TO LET AIRWAYS UTAWALA", description: "NEWLY BUILT 1 BEDROOM TO LET IN A SEMI_OWN COMPOUND LOCATED IN AIRWAYS UTAWALA", generatedTitle: "House to Let in Nairobi, NAIROBI  \u2014 KES 15,000/month", generatedDescription: "NEWLY BUILT 1 BEDROOM TO LET IN A SEMI_OWN COMPOUND LOCATED IN AIRWAYS UTAWALA" },
  "apartment-to-let-nairobi-nairobi-kes-150-000-month": { title: "4 bedroom all ensuite plus DSQ to let, Syokimau", description: "4 bedroom all ensuite with a DSQ for rent Only 8 units in the compound 2 levels with flat roof top 4 bedroom all ensuite Family room Self contained DSQ 4 parking slots", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 150,000/month", generatedDescription: "4 bedroom all ensuite with a DSQ for rent Only 8 units in the compound 2 levels with flat roof top 4 bedroom all ensuite Family room Self contained DSQ 4 parking slots" },
  "apartment-to-let-nairobi-nairobi-kes-65-000-month": { title: "3 bedroom Master ensuite, Syokimau", description: "3 bedroom Master ensuite Spacious master bedroom with walk in closet Garden with grass and flowers 3 parking space 24 hours manned security in the gate", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 65,000/month", generatedDescription: "3 bedroom Master ensuite Spacious master bedroom with walk in closet Garden with grass and flowers 3 parking space 24 hours manned security in the gate" },
  "apartment-to-let-nairobi-nairobi-kes-60-000-month-4": { title: "4 bedroom bungalow to let, utawala", description: "Own compound Master ensuite Walk in closet Sitting at a 50 by 100 plot", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 60,000/month", generatedDescription: "Own compound Master ensuite Walk in closet Sitting at a 50 by 100 plot" },
  "apartment-to-let-nairobi-nairobi-kes-45-000-month": { title: "Modern 3 bedroom house to let,Utawala", description: "Compound of a few Gated community Well lit Very spacious Master ensuite", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 45,000/month", generatedDescription: "Compound of a few Gated community Well lit Very spacious Master ensuite" },
  "apartment-to-let-nairobi-nairobi-kes-18-000-month-3": { title: "1 bedroom to let, Umoja innercore", description: "Gated community Water available 24/7 Wifi network available Electricity is by tokens", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 18,000/month", generatedDescription: "Gated community Water available 24/7 Wifi network available Electricity is by tokens" },
  "apartment-to-let-nairobi-nairobi-kes-17-000-month-3": { title: "1 bedroom to let,Umoja 2", description: "Spacious 1 bedroom to let Security Water 24/7", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 17,000/month", generatedDescription: "Spacious 1 bedroom to let Security Water 24/7" },
  "house-for-sale-nairobi-nairobi-kes-26-000-000": { title: "4 bedroom villa, Kamiti road", description: "Sitting on a 50 by 100 plot 4 spacious ensuite bedroom Sparkling swimming pool Staff quarters Ample outdoor space", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 26,000,000", generatedDescription: "Sitting on a 50 by 100 plot 4 spacious ensuite bedroom Sparkling swimming pool Staff quarters Ample outdoor space" },
  "apartment-to-let-nairobi-nairobi-kes-50-000-month-2": { title: "5 bedroom house to let, utawala", description: "All bedroom ensuite Spacious kitchen Walk in closet Pantry and separate dining Ample parking Cctv surveillance Clean water available", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 50,000/month", generatedDescription: "All bedroom ensuite Spacious kitchen Walk in closet Pantry and separate dining Ample parking Cctv surveillance Clean water available" },
  "house-for-sale-nairobi-nairobi-kes-250-000-000": { title: "4-bedroom, Old Muthaiga, Nairobi", description: "4-bedroom, all en-suite Detached DSQ 1/2 acre of mature landscaped garden Elegant, classic architecture Ample parking space", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 250,000,000", generatedDescription: "4-bedroom, all en-suite Detached DSQ 1/2 acre of mature landscaped garden Elegant, classic architecture Ample parking space" },
  "house-for-sale-laikipia-laikipia-kes-30-000-000": { title: "4-bedroom, Muthaiga Nanyuki", description: "4-bedroom, all en-suite and quite spacious Spacious kitchen with a pantry Parking for 2 cars Sitting on a 1/8 of an acre Access to 20,000l of water storage", generatedTitle: "House for Sale in Laikipia, Laikipia  \u2014 KES 30,000,000", generatedDescription: "4-bedroom, all en-suite and quite spacious Spacious kitchen with a pantry Parking for 2 cars Sitting on a 1/8 of an acre Access to 20,000l of water storage" },
  "apartment-to-let-kisii-kisii-kes-10-000-month": { title: "Two bedroom apartment for rent in kisii suneka", description: "Two bedroom apartment for rent at suneka kisii, spacious rooms,spacious bathrooms,car parking,play ground for kids,water, electricity available and security is guaranteed", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 10,000/month", generatedDescription: "Two bedroom apartment for rent at suneka kisii, spacious rooms,spacious bathrooms,car parking,play ground for kids,water, electricity available and security is guaranteed" },
  "house-for-sale-nairobi-nairobi-kes-240-500-000": { title: "5-bedroom, Old Muthaiga", description: "5-bedroom all en-suite Walk-in closet 2DSQ Laundry room Designated dinning area Ample parking of more than 10 cars", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 240,500,000", generatedDescription: "5-bedroom all en-suite Walk-in closet 2DSQ Laundry room Designated dinning area Ample parking of more than 10 cars" },
  "house-for-sale-kiambu-kiambu-kes-13-600-000": { title: "4-bedroom, Ruiru off bypass", description: "4-bedroom all en-suite Family room A rooftop terrace Semi-open plan kitchen A 3 acres in shared social amenities", generatedTitle: "House for Sale in Kiambu, Kiambu  \u2014 KES 13,600,000", generatedDescription: "4-bedroom all en-suite Family room A rooftop terrace Semi-open plan kitchen A 3 acres in shared social amenities" },
  "apartment-to-let-nairobi-nairobi-kes-7-500-month-3": { title: "Bedsitter, Ruiru bypass", description: "Bedsitter Water available", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 7,500/month", generatedDescription: "Bedsitter Water available" },
  "apartment-to-let-nairobi-nairobi-kes-7-500-month-4": { title: "Bedsitter Kawangware", description: "Bedsitter 7500 per month Water available", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 7,500/month", generatedDescription: "Bedsitter 7500 per month Water available" },
  "apartment-to-let-nairobi-nairobi-kes-11-000-month-2": { title: "1-bedroom, Ngara", description: "I bedroom Spacious Water is available", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 11,000/month", generatedDescription: "I bedroom Spacious Water is available" },
  "apartment-to-let-kisii-kisii-kes-18-000-month": { title: "Two bedroom for rent in kisii", description: "Two bedroom apartment in kisii university kisii,ample car parking, electricity and 24 hr water available, spacious kitchen, spacious bedrooms and bathroom", generatedTitle: "Apartment to Let in Kisii, Kisii \u2014 KES 18,000/month", generatedDescription: "Two bedroom apartment in kisii university kisii,ample car parking, electricity and 24 hr water available, spacious kitchen, spacious bedrooms and bathroom" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-5": { title: "2 bedroom to let, Umoja 2", description: "Spacious Cctv surveillance Ample parking Natural light", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 25,000/month", generatedDescription: "Spacious Cctv surveillance Ample parking Natural light" },
  "apartment-to-let-nairobi-nairobi-kes-18-000-month-4": { title: "2 bedroom to let,Utawala", description: "Spacious unit Modern finishing Excellent natural light Fiber internet available Clean water supply", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 18,000/month", generatedDescription: "Spacious unit Modern finishing Excellent natural light Fiber internet available Clean water supply" },
  "house-to-let-kisii-kisii-kes-30-000-month": { title: "House for rent in kisii", description: "House for rent in kisii nyankongo,ample parking,space for setting a kitchen,water,electrity available, security guaranteed", generatedTitle: "House to Let in Kisii, Kisii  \u2014 KES 30,000/month", generatedDescription: "House for rent in kisii nyankongo,ample parking,space for setting a kitchen,water,electrity available, security guaranteed" },
  "apartment-to-let-nairobi-nairobi-kes-16-000-month-4": { title: "Bedsitter to let,Fedha Estate", description: "Lift available Modern finishing Spacious rooms Modern kitchen cabinets Clean water available 24/7", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 16,000/month", generatedDescription: "Lift available Modern finishing Spacious rooms Modern kitchen cabinets Clean water available 24/7" },
  "apartment-to-let-nairobi-nairobi-kes-30-000-month": { title: "2 bedroom Master ensuite to Let,Utawala", description: "Master ensuite Spacious kitchen Well lit and airy rooms Secure gated community Ample parking", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 30,000/month", generatedDescription: "Master ensuite Spacious kitchen Well lit and airy rooms Secure gated community Ample parking" },
  "house-for-sale-nairobi-nairobi-kes-150-000-000-2": { title: "Elegant 4 bedroom all ensuite villas, Runda", description: "4 spacious bedrooms all ensuite Self contained SQ Fully fitted modern kitchen Private lift Full backup generator Located in secure and serene environment", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 150,000,000", generatedDescription: "4 spacious bedrooms all ensuite Self contained SQ Fully fitted modern kitchen Private lift Full backup generator Located in secure and serene environment" },
  "house-for-sale-nairobi-nairobi-kes-43-000-000": { title: "5 bedroom modern house,kahawa Sukari", description: "5 spacious bedrooms 2 self contained SQ Large compound with ample parking Secure and ideal for family set up Proximity to major schools, shopping center and transport links", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 43,000,000", generatedDescription: "5 spacious bedrooms 2 self contained SQ Large compound with ample parking Secure and ideal for family set up Proximity to major schools, shopping center and transport links" },
  "house-for-sale-nairobi-nairobi-kes-600-000-000": { title: "Karen 5-bedroom, 6-bedroom", description: "5-bedroom and 6-bedroom 2 houses next to each other Total bedrooms 11 All en-suite Modern and exquisite finishes", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 600,000,000", generatedDescription: "5-bedroom and 6-bedroom 2 houses next to each other Total bedrooms 11 All en-suite Modern and exquisite finishes" },
  "house-for-sale-nairobi-nairobi-kes-200-000-000": { title: "Karen 4- bedroom", description: "4-bedroom all en-suite 2 rooms DSQ Modern and exquisite finishes", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 200,000,000", generatedDescription: "4-bedroom all en-suite 2 rooms DSQ Modern and exquisite finishes" },
  "house-to-let-nairobi-nairobi-kes-450-000-month-2": { title: "Lavington 5-bedroom villa", description: "5-bedroom 4- bedroom all en-suite 2-bedroom Walk in closet Study room DSQ", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 450,000/month", generatedDescription: "5-bedroom 4- bedroom all en-suite 2-bedroom Walk in closet Study room DSQ" },
  "house-to-let-nairobi-nairobi-kes-420-000-month-2": { title: "Loresho 4-bedroom bungalow", description: "4 bedrooms All en-suite", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 420,000/month", generatedDescription: "4 bedrooms All en-suite" },
  "apartment-to-let-kisii-kisii-kes-10-000-month-2": { title: "Two bedroom apartment at jogoo kisii", description: "Two bedroom apartment at jogoo,ample parking,spacious,electricity, water available", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 10,000/month", generatedDescription: "Two bedroom apartment at jogoo,ample parking,spacious,electricity, water available" },
  "house-to-let-nairobi-nairobi-kes-120-000-month": { title: "4 bedroom masionette to let, Kenyatta road", description: "In a gated community On a 50 by 100 plot Cabro paved driveways Intercom systems Open kitchen Near malls and schools", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 120,000/month", generatedDescription: "In a gated community On a 50 by 100 plot Cabro paved driveways Intercom systems Open kitchen Near malls and schools" },
  "house-for-sale-nairobi-nairobi-kes-16-000-000": { title: "Modern 3 bedroom bungalow,Ruiru", description: "Located just 4km from Ruiru town 3 bedroom all ensuite Spacious ensuite servant quater Flat roof design Packing space for 2 cars", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 16,000,000", generatedDescription: "Located just 4km from Ruiru town 3 bedroom all ensuite Spacious ensuite servant quater Flat roof design Packing space for 2 cars" },
  "apartment-to-let-kisii-kisii-kes-7-000-month": { title: "One bedroom for rent in nyambera kisii", description: "One bedroom for rent near nyambera primary school, security,water and electricity is available", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 7,000/month", generatedDescription: "One bedroom for rent near nyambera primary school, security,water and electricity is available" },
  "apartment-to-let-kisii-kisii-kes-8-500-month": { title: "One bedroom for rent at kiogoro kisii", description: "One bedroom for rent at kiogoro,water available,the house is spacious, security and water is available", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 8,500/month", generatedDescription: "One bedroom for rent at kiogoro,water available,the house is spacious, security and water is available" },
  "apartment-to-let-kisii-kisii-kes-8-000-month": { title: "One bedroom for rent in nyamataro kisii", description: "One bedroom for rent in nyamataro kisii,ample parking, security available and water", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 8,000/month", generatedDescription: "One bedroom for rent in nyamataro kisii,ample parking, security available and water" },
  "apartment-to-let-utawala-utawala-kes-10-000-month": { title: "1 bedroom to let, Githunguri Utawala", description: "Secure compound Water available 24/7", generatedTitle: "Apartment to Let in Utawala, Utawala  \u2014 KES 10,000/month", generatedDescription: "Secure compound Water available 24/7" },
  "house-for-sale-nyeri-nyeri-kes-350-000-000": { title: "Maisonette for sale,Nyeri,kingongo", description: "This massive maisonette contains of 17 rooms. Ideal for both residential and commercial use It's is located just 5 minutes drive from Nyeri town. Sitting on an acre piece of land", generatedTitle: "House for Sale in Nyeri, Nyeri  \u2014 KES 350,000,000", generatedDescription: "This massive maisonette contains of 17 rooms. Ideal for both residential and commercial use It's is located just 5 minutes drive from Nyeri town. Sitting on an acre piece of land" },
  "apartment-for-sale-nairobi-nairobi-kes-110-000-000": { title: "Flat for sale,Kamakis", description: "Consists of 38 units of one bedroom each 25k per unit Total income per month 950k. Its fully occupied. Selling price 110M slightly negotiable", generatedTitle: "Apartment for Sale in Nairobi, NAIROBI  \u2014 KES 110,000,000", generatedDescription: "Consists of 38 units of one bedroom each 25k per unit Total income per month 950k. Its fully occupied. Selling price 110M slightly negotiable" },
  "apartment-for-sale-nairobi-nairobi-kes-450-000-000": { title: "Prime Parklands Commercial Property for sale", description: "1. Basement + ground floor ample secure car parking 2.Lift installed for convenience 3.Tourching a tarmac road 4. Direct frontage rooftop which has executive sitting area with provisions for restaurant and FULL Nairobi City skyline view 5. Title:Leasehold -Title ready 6.Plot size: Slightly bigger than 1/8 Acre 7.Walking distance to Nairobi CBD 8.CURRENT PERFORMANCE: 31 units of 2 bedroom @ 55,000 and 10 units of 3 bedroom @65,000 TOTAL MONTHLY INCOME:2,355,000 when fully tenanted", generatedTitle: "Apartment for Sale in Nairobi, NAIROBI  \u2014 KES 450,000,000", generatedDescription: "1. Basement + ground floor ample secure car parking 2.Lift installed for convenience 3.Tourching a tarmac road 4. Direct frontage rooftop which has executive sitting area with provisions for restaurant and FULL Nairobi City skyline view 5. Title:Leasehold -Title ready 6.Plot size: Slightly bigger than 1/8 Acre 7.Walking distance to Nairobi CBD 8.CURRENT PERFORMANCE: 31 units of 2 bedroom @ 55,000 and 10 units of 3 bedroom @65,000 TOTAL MONTHLY INCOME:2,355,000 when fully tenanted" },
  "house-for-sale-nairobi-nairobi-kes-19-000-000": { title: "3 bedroom all ensuite,Ruiru Matinga", description: "3 bedroom all ensuite Well fit rooms Modern finishing and elegant interiors Stylish gypsum ceiling Fitted kitchen cabinets Modern interior and exterior lighting", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 19,000,000", generatedDescription: "3 bedroom all ensuite Well fit rooms Modern finishing and elegant interiors Stylish gypsum ceiling Fitted kitchen cabinets Modern interior and exterior lighting" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-5": { title: "5 bedroom all ensuite,Donholm estate", description: "5 bedroom all ensuite located and Donholm estate With spacious lounge with natural light Separate dining area Fully fitted modern kitchen Laundry area Front yard and back yard", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 20,000,000", generatedDescription: "5 bedroom all ensuite located and Donholm estate With spacious lounge with natural light Separate dining area Fully fitted modern kitchen Laundry area Front yard and back yard" },
  "apartment-for-sale-kiambu-kiambu-kes-65-000-000": { title: "Newly built apartments for sale,kirigiti, Kiambu", description: "It consist of; 8 units 2 bedrooms 12 units 1 bedrooms 4 units bedsitters Parking space available for 20 cars Bank finance accepted", generatedTitle: "Apartment for Sale in Kiambu, Kiambu  \u2014 KES 65,000,000", generatedDescription: "It consist of; 8 units 2 bedrooms 12 units 1 bedrooms 4 units bedsitters Parking space available for 20 cars Bank finance accepted" },
  "house-for-sale-nairobi-nairobi-kes-25-000-000-3": { title: "5 bedroom all ensuite, Ruiru", description: "5 bedroom all ensuite in Ruiru Just minutes from Thika road Sitting in a 50 by 100 plot Modern open kitchen Spacious lodge and separate dining room Roof top terrace with pergola and sitting area", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 25,000,000", generatedDescription: "5 bedroom all ensuite in Ruiru Just minutes from Thika road Sitting in a 50 by 100 plot Modern open kitchen Spacious lodge and separate dining room Roof top terrace with pergola and sitting area" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month-5": { title: "3 bedroom Syokimau", description: "3-bedroom Spacious unit Ample parking space Installed instant shower Closed inbuilt wardrobes Airy and well naturally lit", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 35,000/month", generatedDescription: "3-bedroom Spacious unit Ample parking space Installed instant shower Closed inbuilt wardrobes Airy and well naturally lit" },
  "apartment-to-let-kiambu-kiambu-kes-40-000-month": { title: "Lower-Kabete 3 bedroom", description: "3 bedroom Ample parking space Installed instant shower Closed inbuilt wardrobes Spacious unit Airy and well naturally lit Clean water supply", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 40,000/month", generatedDescription: "3 bedroom Ample parking space Installed instant shower Closed inbuilt wardrobes Spacious unit Airy and well naturally lit Clean water supply" },
  "house-to-let-nairobi-nairobi-kes-260-000-month": { title: "Lavington 4 Bedroom Townhouse to Let", description: "An executive 4-bedroom townhouse to let Located in the leafy suburbs of Lavington In a gated and controlled community In a compound of just 5 units All bedrooms are en-suite Has a detached servant quarter Well-manicured private garden Sufficient water supply and storage Ample parking In a secure and serene environment", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 260,000/month", generatedDescription: "An executive 4-bedroom townhouse to let Located in the leafy suburbs of Lavington In a gated and controlled community In a compound of just 5 units All bedrooms are en-suite Has a detached servant quarter Well-manicured private garden Sufficient water supply and storage Ample parking In a secure and serene environment" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-8": { title: "1 bedroom to let, Umoja 1", description: "Secure compound Ample parking Water available 24/7 Rooms well lit", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 10,000/month", generatedDescription: "Secure compound Ample parking Water available 24/7 Rooms well lit" },
  "apartment-to-let-makutano-makutano-kes-5-500-month": { title: "Bedsitter to let,Makutano", description: "With secure compound Ample parking Available water 24/7 Installed instant shower Clean compound", generatedTitle: "Apartment to Let in Makutano, makutano \u2014 KES 5,500/month", generatedDescription: "With secure compound Ample parking Available water 24/7 Installed instant shower Clean compound" },
  "apartment-to-let-nairobi-nairobi-kes-5-500-month": { title: "Bedsitter to let, Kiserian town", description: "Bedsitter to let in Kiserian town behind cooperative bank With fresh water and tight security Free WiFi Ample parking", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 5,500/month", generatedDescription: "Bedsitter to let in Kiserian town behind cooperative bank With fresh water and tight security Free WiFi Ample parking" },
  "apartment-to-let-kilifi-kilifi-kes-9-000-month": { title: "1 bedroom to let,Kilifi", description: "1 bedroom to let With fresh water Security and free WiFi Ample parking", generatedTitle: "Apartment to Let in Kilifi, Kilifi \u2014 KES 9,000/month", generatedDescription: "1 bedroom to let With fresh water Security and free WiFi Ample parking" },
  "house-to-let-nairobi-nairobi-kes-120-000-month-2": { title: "4 bedroom all ensuite to let, Kenyatta road", description: "Own compound in a gated community Own perimeter wall and gate Sit on a 50 by 100 plot Near a mall Modern open kitchen", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 120,000/month", generatedDescription: "Own compound in a gated community Own perimeter wall and gate Sit on a 50 by 100 plot Near a mall Modern open kitchen" },
  "house-for-sale-nairobi-nairobi-kes-14-000-000": { title: "3 bedroom all ensuite Kenyatta road", description: "3 bedroom all ensuite sitting in a 50 by 100 plot Gated community Near malls Open kitchen Ensuite DSQ", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 14,000,000", generatedDescription: "3 bedroom all ensuite sitting in a 50 by 100 plot Gated community Near malls Open kitchen Ensuite DSQ" },
  "house-to-let-kisii-kisii-kes-2-500-month": { title: "Single rooms for rent", description: "Single rooms for rent", generatedTitle: "House to Let in Kisii, Kisii  \u2014 KES 2,500/month", generatedDescription: "Single rooms for rent" },
  "apartment-to-let-nyeri-nyeri-kes-5-000-month": { title: "Bedsitter to let,Skuta, Nyeri", description: "Bedsitter in Skuta near oil Com Ample parking Free wifi Extension from main house but has own compound Token electricity Laundry area", generatedTitle: "Apartment to Let in Nyeri, Nyeri  \u2014 KES 5,000/month", generatedDescription: "Bedsitter in Skuta near oil Com Ample parking Free wifi Extension from main house but has own compound Token electricity Laundry area" },
  "house-to-let-nyeri-nyeri-kes-20-000-month": { title: "Modern and Spacious 3 bedroom house to let", description: "3 bedroom to let in skuta near oil Com Own compound Electric fence instant installed hot shower Laundry area Token electricity All bedroom ensuite", generatedTitle: "House to Let in Nyeri, Nyeri  \u2014 KES 20,000/month", generatedDescription: "3 bedroom to let in skuta near oil Com Own compound Electric fence instant installed hot shower Laundry area Token electricity All bedroom ensuite" },
  "house-for-sale-nyeri-nyeri-kes-4-500-000": { title: "3 bedroom house,Chaka, Nyeri", description: "3 bedroom house, hidden roof for sale in Chaka town, Nyeri county Sitting on an 1/8 Water and electricity connected Secure and peaceful environment", generatedTitle: "House for Sale in Nyeri, Nyeri  \u2014 KES 4,500,000", generatedDescription: "3 bedroom house, hidden roof for sale in Chaka town, Nyeri county Sitting on an 1/8 Water and electricity connected Secure and peaceful environment" },
  "house-for-sale-kericho-kericho-kes-10-000-000": { title: "3 bedroom house in Kericho", description: "3 bedroom house sitting on 1/4 an acre Ideal for family residential All social amenities available It's about 500 meters off southern bypass road", generatedTitle: "House for Sale in Kericho, Kericho  \u2014 KES 10,000,000", generatedDescription: "3 bedroom house sitting on 1/4 an acre Ideal for family residential All social amenities available It's about 500 meters off southern bypass road" },
  "house-to-let-nairobi-nairobi-kes-300-000-month": { title: "4 bedroom , DSQ Township,Runda,Kiambu road", description: "4 bedroom all ensuite DSQ for staff TV room Private garden Back up generator Borehole water supply", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 300,000/month", generatedDescription: "4 bedroom all ensuite DSQ for staff TV room Private garden Back up generator Borehole water supply" },
  "house-to-let-kisii-kisii-kes-2-500-month-2": { title: "Single rooms for rent", description: "Single rooms for rent", generatedTitle: "House to Let in Kisii, Kisii  \u2014 KES 2,500/month", generatedDescription: "Single rooms for rent" },
  "apartment-to-let-nairobi-nairobi-kes-95-000-month": { title: "3bed Apt langata Rd", description: "3 Bed (2 Ensuite) with SQ ,on 7th Flr. Ample parking, back up generator /water supply and solar panels. Open plan Kitchen, spacious wash area and balcony.", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 95,000/month", generatedDescription: "3 Bed (2 Ensuite) with SQ ,on 7th Flr. Ample parking, back up generator /water supply and solar panels. Open plan Kitchen, spacious wash area and balcony." },
  "house-to-let-nairobi-nairobi-kes-700-000-month": { title: "Elegant 5 bedroom Ambassadorial residence", description: "5 bedroom Ambassadorial residence all ensuite situated within a secured gated community in the prestigious lower Kabete neighborhood Set on a private one acre compound DSQ", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 700,000/month", generatedDescription: "5 bedroom Ambassadorial residence all ensuite situated within a secured gated community in the prestigious lower Kabete neighborhood Set on a private one acre compound DSQ" },
  "apartment-to-let-kisii-kisii-kes-4-500-month": { title: "Bedsitters for rent", description: "Bedsitters for rent", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 4,500/month", generatedDescription: "Bedsitters for rent" },
  "apartment-to-let-kisii-kisii-kes-8-000-month-2": { title: "Apartment for rent", description: "One and two bedroom,ample parking, security guaranteed", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 8,000/month", generatedDescription: "One and two bedroom,ample parking, security guaranteed" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-4": { title: "1-bedroom, Westlands", description: "1 bedroom Spacious, own compound, ample parking space", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 20,000/month", generatedDescription: "1 bedroom Spacious, own compound, ample parking space" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-6": { title: "Bedsitter, Westlands", description: "Bedsitter Spacious", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 15,000/month", generatedDescription: "Bedsitter Spacious" },
  "house-to-let-nairobi-nairobi-kes-300-000-month-2": { title: "Runda Evergreen,5 bedroom house to let", description: "Expansive living and dining area Well manicured half acre garden DSQ for 2 Ample parking space Secure neighborhood", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 300,000/month", generatedDescription: "Expansive living and dining area Well manicured half acre garden DSQ for 2 Ample parking space Secure neighborhood" },
  "house-for-sale-nairobi-nairobi-kes-200-000-000-2": { title: "5 bedroom modern house for sale,Karen", description: "5 bedroom sitting in half an acre land Gated community with only 10 units Open dinning room Family room upstairs A private swimming pool", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 200,000,000", generatedDescription: "5 bedroom sitting in half an acre land Gated community with only 10 units Open dinning room Family room upstairs A private swimming pool" },
  "house-to-let-diani-diani-kes-10-000-month": { title: "3 bedroom Villa in Diani Beach", description: "3 bedroom villa for staycation,10000 per night,has a pool wifi and 24/7 security 400 meters from the beach", generatedTitle: "House to Let in Diani, Diani  \u2014 KES 10,000/month", generatedDescription: "3 bedroom villa for staycation,10000 per night,has a pool wifi and 24/7 security 400 meters from the beach" },
  "apartment-to-let-kiambu-kiambu-kes-9-000-month-2": { title: "1-bedroom Ruiru", description: "I bedroom Secure compound Ample parking Availability of water 24/7 Inbuilt kitchen cabinets Installed instant shower Room well lit", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 9,000/month", generatedDescription: "I bedroom Secure compound Ample parking Availability of water 24/7 Inbuilt kitchen cabinets Installed instant shower Room well lit" },
  "apartment-to-let-kiambu-kiambu-kes-15-000-month-2": { title: "1-bedroom Ruiru", description: "I bedroom spacious Secure compound", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 15,000/month", generatedDescription: "I bedroom spacious Secure compound" },
  "apartment-to-let-kiambu-kiambu-kes-25-000-month": { title: "2-bedroom apartment", description: "2- bedroom Spacious Modern kitchen", generatedTitle: "Apartment to Let in Kiambu, Kiambu  \u2014 KES 25,000/month", generatedDescription: "2- bedroom Spacious Modern kitchen" },
  "house-for-sale-kiambu-kiambu-kes-13-500-000": { title: "3- bedroom Bungalow", description: "3-bedroom all en-suite Detached self-contained DSQ (ensuite) Modern open-plan kitchen with quality cabinetry Ample parking space", generatedTitle: "House for Sale in Kiambu, Kiambu  \u2014 KES 13,500,000", generatedDescription: "3-bedroom all en-suite Detached self-contained DSQ (ensuite) Modern open-plan kitchen with quality cabinetry Ample parking space" },
  "house-to-let-kisii-kisii-kes-15-000-month": { title: "Two bedroom for rent", description: "Two bedroom house for rent,own compound, security, ample parking", generatedTitle: "House to Let in Kisii, Kisii  \u2014 KES 15,000/month", generatedDescription: "Two bedroom house for rent,own compound, security, ample parking" },
  "apartment-to-let-kisii-kisii-kes-8-500-month-2": { title: "Two bedroom apartment for rent", description: "Two bedroom apartment,water is available, security guaranteed", generatedTitle: "Apartment to Let in Kisii, Kisii  \u2014 KES 8,500/month", generatedDescription: "Two bedroom apartment,water is available, security guaranteed" },
  "house-to-let-nairobi-nairobi-kes-400-000-month": { title: "House to let, Spring valley, Westlands", description: "Spacious living room and dining room Closed fully fitted kitchen Dedicated laundry place Private garden Ample parking lot", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 400,000/month", generatedDescription: "Spacious living room and dining room Closed fully fitted kitchen Dedicated laundry place Private garden Ample parking lot" },
  "house-for-sale-nairobi-nairobi-kes-600-000-000-2": { title: "6 bedroom house,Runda", description: "6 bedrooms 5 sitting rooms House office Swimming pool Remote controlled gate Gym Ample parking Borehole Gazebo", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 600,000,000", generatedDescription: "6 bedrooms 5 sitting rooms House office Swimming pool Remote controlled gate Gym Ample parking Borehole Gazebo" },
  "house-for-sale-nairobi-nairobi-kes-140-000-000": { title: "5 bedroom villa for sale, Lavington", description: "Near lavington mall 5 spacious bedrooms all ensuite Elegant family and TV room Private beautiful garden Full backup generator", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 140,000,000", generatedDescription: "Near lavington mall 5 spacious bedrooms all ensuite Elegant family and TV room Private beautiful garden Full backup generator" },
  "apartment-to-let-nairobi-nairobi-kes-175-000-month": { title: "1 bedroom fully furnished, Riverside Square Apartment", description: "Fully furnished 1 bedroom apartment High security Heated swimming pool Gym Entertainment area", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 175,000/month", generatedDescription: "Fully furnished 1 bedroom apartment High security Heated swimming pool Gym Entertainment area" },
  "house-for-sale-nairobi-nairobi-kes-7-000-000": { title: "3 bedroom house for sale,Nkoroi,Ongata Rongai", description: "Sitting in a 50 by 100 plot Spacious compound Well developed area Well planned payment plan with a deposit of 4 million", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 7,000,000", generatedDescription: "Sitting in a 50 by 100 plot Spacious compound Well developed area Well planned payment plan with a deposit of 4 million" },
  "house-for-sale-nairobi-nairobi-kes-14-000-000-2": { title: "4 bedroom all ensuite,ongata Rongai", description: "4 bedroom all ensuite 5 modern bathrooms with pantries and laundry room Cabro paved driveways Ample nature and external lighting", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 14,000,000", generatedDescription: "4 bedroom all ensuite 5 modern bathrooms with pantries and laundry room Cabro paved driveways Ample nature and external lighting" },
  "house-for-sale-nairobi-nairobi-kes-26-000-000-2": { title: "5 bedroom masionette, Ruiru, Mugutha", description: "5 bedroom all ensuite Family room Detached DSQ Own compound Sitting on a 50 by 100 plot Spacious and modern design", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 26,000,000", generatedDescription: "5 bedroom all ensuite Family room Detached DSQ Own compound Sitting on a 50 by 100 plot Spacious and modern design" },
  "house-for-sale-nairobi-nairobi-kes-44-000-000": { title: "5 bedroom house,Kahawa Sukari", description: "5 spacious bedrooms 2 SQs Large compound with ample parking Secure and quiet for family set up", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 44,000,000", generatedDescription: "5 spacious bedrooms 2 SQs Large compound with ample parking Secure and quiet for family set up" },
  "house-for-sale-nairobi-nairobi-kes-23-000-000": { title: "5 bedroom all ensuite,Kamangu,Kikuyu", description: "5 bedroom all ensuite with SQ Study room Backyard garden Swimming pool Fully equipped gym", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 23,000,000", generatedDescription: "5 bedroom all ensuite with SQ Study room Backyard garden Swimming pool Fully equipped gym" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-7": { title: "1 bedroom for let,Utawala", description: "Located in Utawala benedictor Few tenants in the compound (8) Walking distance from tarmac Dealing with landlord Well gated community", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 15,000/month", generatedDescription: "Located in Utawala benedictor Few tenants in the compound (8) Walking distance from tarmac Dealing with landlord Well gated community" },
  "house-for-sale-nairobi-nairobi-kes-10-000-000-2": { title: "3 bedroom house for sale,Ruiru", description: "3 bedroom all ensuite 4 km from Ruiru town 400M from the tarmac road Sitting on a 50 by 100 plot", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 10,000,000", generatedDescription: "3 bedroom all ensuite 4 km from Ruiru town 400M from the tarmac road Sitting on a 50 by 100 plot" },
  "house-for-sale-nairobi-nairobi-kes-27-000-000-2": { title: "4 bedroom for sale, Membley estate", description: "4 bedroom,2 ensuite Mature garden Fresh water reservor Gated community Servant quater", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 27,000,000", generatedDescription: "4 bedroom,2 ensuite Mature garden Fresh water reservor Gated community Servant quater" },
  "house-for-sale-nairobi-nairobi-kes-90-000-000": { title: "4 bedroom all ensuite, Thindigua,Kiambu road", description: "House in a 1/4 acre land Large sitting area with double volume Separate dining area Pantry and laundry area Home office Family room", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 90,000,000", generatedDescription: "House in a 1/4 acre land Large sitting area with double volume Separate dining area Pantry and laundry area Home office Family room" },
  "house-for-sale-nairobi-nairobi-kes-90-000-000-2": { title: "4 bedroom all ensuite, Kiambu road", description: "4 bedroom all ensuite Gated community with 14 houses Cctv and manned security at the entrance Borehole Tv area", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 90,000,000", generatedDescription: "4 bedroom all ensuite Gated community with 14 houses Cctv and manned security at the entrance Borehole Tv area" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000-5": { title: "A flat roof maisonette in Kenyatta road", description: "A flat roof maisonette in Kenyatta road off Thika super highway 4 bedroom all ensuite 5 bathroom Modern finishes 25 minutes from cbd(Nairobi) Semi detached ensuite DSQ", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 30,000,000", generatedDescription: "A flat roof maisonette in Kenyatta road off Thika super highway 4 bedroom all ensuite 5 bathroom Modern finishes 25 minutes from cbd(Nairobi) Semi detached ensuite DSQ" },
  "house-for-sale-nairobi-nairobi-kes-15-000-000-4": { title: "Elegant 4 bedroom,all ensuite, Ruiru", description: "Elegant 4 bedroom located at Mugutha estate ruiru All ensuite With ready title deed Well planned pay plan for you", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 15,000,000", generatedDescription: "Elegant 4 bedroom located at Mugutha estate ruiru All ensuite With ready title deed Well planned pay plan for you" },
  "house-for-sale-nairobi-nairobi-kes-27-000-000-3": { title: "4 bedroom masionette, Membley estate,Ruiru", description: "All bedroom ensuite Fully fitted kitchen with water purifier Attic Self contained staff quarter Master bedroom with a walk in closet and jacuzzi", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 27,000,000", generatedDescription: "All bedroom ensuite Fully fitted kitchen with water purifier Attic Self contained staff quarter Master bedroom with a walk in closet and jacuzzi" },
  "house-for-sale-eldoret-eldoret-kes-30-000-000": { title: "Ultra modern 4 bedroom Maisonette, Eldoret", description: "4 spacious bedrooms Detached self contained SQ Exclusive gated estate with only 4 units Flexible payment plan", generatedTitle: "House for Sale in Eldoret, Eldoret  \u2014 KES 30,000,000", generatedDescription: "4 spacious bedrooms Detached self contained SQ Exclusive gated estate with only 4 units Flexible payment plan" },
  "land-to-let-mombasa-mombasa-kes-350-000-month": { title: "Nyali", description: "I acre for lease Private Beach", generatedTitle: "Land to Let in Mombasa, Mombasa  \u2014 KES 350,000/month", generatedDescription: "I acre for lease Private Beach" },
  "apartment-to-let-nairobi-nairobi-kes-6-000-month": { title: "Kimbo bedsitter", description: "6000, well conditioned", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 6,000/month", generatedDescription: "6000, well conditioned" },
  "apartment-to-let-nairobi-nairobi-kes-28-000-month": { title: "Kimbo 2 or 3 bedroom", description: "2 bedroom is 17000 3 bedroom is 28000", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 28,000/month", generatedDescription: "2 bedroom is 17000 3 bedroom is 28000" },
  "house-for-sale-nairobi-nairobi-kes-45-000-000-2": { title: "Mansion for sale,Kahawa Sukari", description: "Mansion for sale in Kahawa Sukari 4 bedroom all ensuite Dsq Ready title deed Sitting on a quarter of an acre Few meters from Thika road", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 45,000,000", generatedDescription: "Mansion for sale in Kahawa Sukari 4 bedroom all ensuite Dsq Ready title deed Sitting on a quarter of an acre Few meters from Thika road" },
  "house-for-sale-kitengela-kitengela-kes-30-000-000": { title: "4 bedroom house,Chunia estate, Kitengela", description: "Sitting on a bigger quarter an acre plot Spacious room 4 bedroom all ensuite Ready title deed", generatedTitle: "House for Sale in Kitengela, Kitengela  \u2014 KES 30,000,000", generatedDescription: "Sitting on a bigger quarter an acre plot Spacious room 4 bedroom all ensuite Ready title deed" },
  "house-for-sale-kisumu-kisumu-kes-65-000-000": { title: "Beach house,3 bedroom,Dunga, Kisumu", description: "Beach house sitting on half an acre 3 bedroom all ensuite Gently sloping and easy accessible Calm neighborhood Ready title deed", generatedTitle: "House for Sale in Kisumu, Kisumu  \u2014 KES 65,000,000", generatedDescription: "Beach house sitting on half an acre 3 bedroom all ensuite Gently sloping and easy accessible Calm neighborhood Ready title deed" },
  "house-for-sale-nairobi-nairobi-kes-27-000-000-4": { title: "4 bedroom villa, Kamiti road,Tatu City", description: "4 spacious bedrooms Dsq Contemporary architecture with premium finishes Private parking and landscaped surrounding", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 27,000,000", generatedDescription: "4 spacious bedrooms Dsq Contemporary architecture with premium finishes Private parking and landscaped surrounding" },
  "house-for-sale-nairobi-nairobi-kes-44-000-000-2": { title: "5 bedroom house, Kahawa Sukari", description: "5 bedroom masionette for sale Ready title deed Sitting on a slightly larger than a quarter of acre plot. With a Dsq", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 44,000,000", generatedDescription: "5 bedroom masionette for sale Ready title deed Sitting on a slightly larger than a quarter of acre plot. With a Dsq" },
  "house-for-sale-nairobi-nairobi-kes-23-000-000-2": { title: "5 bedroom house,Mugutha,Ruiru", description: "5 bedroom house with an SQ,all ensuite for sale at Mugutha in a gated estate of 5 units Ready title deed", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 23,000,000", generatedDescription: "5 bedroom house with an SQ,all ensuite for sale at Mugutha in a gated estate of 5 units Ready title deed" },
  "house-for-sale-nairobi-nairobi-kes-13-000-000": { title: "4 bedroom masionette in Ruiru", description: "4 bedroom house with flat roof,modern kitchen,with perimeter wall with metallic gate Sitting at a 40*60 plot With ready title deed", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 13,000,000", generatedDescription: "4 bedroom house with flat roof,modern kitchen,with perimeter wall with metallic gate Sitting at a 40*60 plot With ready title deed" },
  "house-for-sale-nairobi-nairobi-kes-400-000-000": { title: "Maisonette, Runda", description: "Fully furnished with high end finished and stylish decor Sitting on a 1/2 acre plot in a secure and serene environment Currently generating a rental income of Kshs.1.3m per month Ideal for diplomatic residence, executive rental or private family living", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 400,000,000", generatedDescription: "Fully furnished with high end finished and stylish decor Sitting on a 1/2 acre plot in a secure and serene environment Currently generating a rental income of Kshs.1.3m per month Ideal for diplomatic residence, executive rental or private family living" },
  "house-for-sale-nairobi-nairobi-kes-250-000-000-2": { title: "5-bedroom Nyari, Kiambu", description: "5-bedroom Sitting on a 1/2 acre Gated community Featuring all en-suite bedroom Elegant bathroom Private entertainment area with can be used as gym or office", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 250,000,000", generatedDescription: "5-bedroom Sitting on a 1/2 acre Gated community Featuring all en-suite bedroom Elegant bathroom Private entertainment area with can be used as gym or office" },
  "house-for-sale-nairobi-nairobi-kes-140-000-000-2": { title: "5-bedroom, Lavington", description: "Exclusive 3-story design Open plan layout with floor to ceiling glass doors Landscaped garden and panoramic views Spacious open plan kitchen with a separate chef's kitchen Ample parking space 24/7 high end security with CCCTV Fully integrated home automation for lighting, doors and curtains", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 140,000,000", generatedDescription: "Exclusive 3-story design Open plan layout with floor to ceiling glass doors Landscaped garden and panoramic views Spacious open plan kitchen with a separate chef's kitchen Ample parking space 24/7 high end security with CCCTV Fully integrated home automation for lighting, doors and curtains" },
  "house-to-let-nairobi-nairobi-kes-380-000-month": { title: "5 bedroom, Lavington", description: "5 bedroom Palatial living space Gourmet kitchen Luxurious bedroom", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 380,000/month", generatedDescription: "5 bedroom Palatial living space Gourmet kitchen Luxurious bedroom" },
  "house-to-let-nairobi-nairobi-kes-350-000-month": { title: "4 bedroom luxurious Villa for rent,Runda", description: "5 bedroom villa for rent in Runda Spacious interior with premium finishes Natural light 350,000/= per month", generatedTitle: "House to Let in Nairobi, Nairobi  \u2014 KES 350,000/month", generatedDescription: "5 bedroom villa for rent in Runda Spacious interior with premium finishes Natural light 350,000/= per month" },
  "house-for-sale-nairobi-nairobi-kes-50-000-000-2": { title: "5 bedroom for sale, Membley estate,ruiru", description: "5 bedroom for sale, Membley estate, ruiru Approximately 800 meters off tarmac road Gated community with ready title deed Sitting in a 100 by 100 fits Ready title deed", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 50,000,000", generatedDescription: "5 bedroom for sale, Membley estate, ruiru Approximately 800 meters off tarmac road Gated community with ready title deed Sitting in a 100 by 100 fits Ready title deed" },
  "apartment-to-let-nairobi-nairobi-kes-120-000-month-2": { title: "Riverside, Westlands", description: "High end 2 bedroom apartments in new building", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 120,000/month", generatedDescription: "High end 2 bedroom apartments in new building" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-9": { title: "Orchid Residency, Westlands", description: "2 bedroom furnished apartments, 12000 per night", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 12,000/month", generatedDescription: "2 bedroom furnished apartments, 12000 per night" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-6": { title: "1 bedroom", description: "Very spacious 1 bedroom, easy to access and it's new", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 25,000/month", generatedDescription: "Very spacious 1 bedroom, easy to access and it's new" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-5": { title: "Apartment", description: "I bedroom. Very spacious. Along the mainroad", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 20,000/month", generatedDescription: "I bedroom. Very spacious. Along the mainroad" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-6": { title: "1 Bedroom", description: "easy to access along the outering road highway", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 20,000/month", generatedDescription: "easy to access along the outering road highway" },
  "commercial-to-let-nairobi-nairobi-kes-30-000-month": { title: "Office space", description: "They are easy to access and very affordable for office space", generatedTitle: "Commercial to Let in Nairobi, Nairobi  \u2014 KES 30,000/month", generatedDescription: "They are easy to access and very affordable for office space" },
  "house-for-sale-nairobi-nairobi-kes-350-000-000-2": { title: "5 bedroom +2 bedroom dsq ,Runda", description: "5 bedroom all ensuite home in Runda Evergreen with pool rooftop office and 2 bedroom DSQ. Sitting on half acre.", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 350,000,000", generatedDescription: "5 bedroom all ensuite home in Runda Evergreen with pool rooftop office and 2 bedroom DSQ. Sitting on half acre." },
  "apartment-for-sale-kiambu-county-kiambu-county-kes-24-000-000": { title: "4 bedroom,all ensuite,Ruiru", description: "4 bedroom all ensuite, fully fitted kitchen with pantries, family room,dsq, ample parking for 4 cars,access to the roof Terence.", generatedTitle: "Apartment for Sale in Kiambu County, Kiambu county  \u2014 KES 24,000,000", generatedDescription: "4 bedroom all ensuite, fully fitted kitchen with pantries, family room,dsq, ample parking for 4 cars,access to the roof Terence." },
  "house-for-sale-nairobi-nairobi-kes-29-000-000": { title: "4 bedroom, All ensuite, Kamiti road", description: "Gated community ,4 bedroom all ensuite,own compound plus 2 Dsqs Has study room and office Sitting in a 50*100 plot", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 29,000,000", generatedDescription: "Gated community ,4 bedroom all ensuite,own compound plus 2 Dsqs Has study room and office Sitting in a 50*100 plot" },
  "house-for-sale-kiambu-county-kiambu-county-kes-81-000-000": { title: "4 bedroom Maisonette,Kijani Ridge,Tatu city", description: "4 bedroom with staff quarters,family, laundry room,gym room,sauna and steam bathroom Fitted with solar power panels and kplc back up. Solar water heater Automated sliding gate On a 100*100 fits piece of land.", generatedTitle: "House for Sale in Kiambu County, Kiambu county  \u2014 KES 81,000,000", generatedDescription: "4 bedroom with staff quarters,family, laundry room,gym room,sauna and steam bathroom Fitted with solar power panels and kplc back up. Solar water heater Automated sliding gate On a 100*100 fits piece of land." },
  "house-for-sale-kiambu-county-kiambu-county-kes-9-000-000": { title: "3 bedroom,all ensuite,Ruiru,Kimbo", description: "3 bedroom,all ensuite with flatroof.its 2.5 kms from Thika super highway It has modern and elegant finishes Spacious sunken living room fitted with modern gypsum and strip lights It's sitter on a plot size bigger than 40*60 with ready title deed.", generatedTitle: "House for Sale in Kiambu County, Kiambu county  \u2014 KES 9,000,000", generatedDescription: "3 bedroom,all ensuite with flatroof.its 2.5 kms from Thika super highway It has modern and elegant finishes Spacious sunken living room fitted with modern gypsum and strip lights It's sitter on a plot size bigger than 40*60 with ready title deed." },
  "apartment-for-sale-nairobi-nairobi-kes-32-000-000": { title: "4 bedroom,all ensuite,Kamiti road", description: "4 bedroom all ensuite plus 2 Dsqs and office on own compound in a controlled estate.Sitted on a plot size bigger than 50 by 100.", generatedTitle: "Apartment for Sale in Nairobi, Nairobi  \u2014 KES 32,000,000", generatedDescription: "4 bedroom all ensuite plus 2 Dsqs and office on own compound in a controlled estate.Sitted on a plot size bigger than 50 by 100." },
  "house-to-let-kitengela-kitengela-kes-35-000-month": { title: "3 Bed Bungalow @ Muigai Estate, Kitengela", description: "A well finished 3 Bed Bungalow, master ensuite.", generatedTitle: "House to Let in Kitengela, Kitengela  \u2014 KES 35,000/month", generatedDescription: "A well finished 3 Bed Bungalow, master ensuite." },
  "house-to-let-kitengela-kitengela-kes-44-000-month": { title: "3 Bed Hse in Muigai Estate, Kitengela", description: "A neat 3 Bed bungalow in a Gated community", generatedTitle: "House to Let in Kitengela, Kitengela  \u2014 KES 44,000/month", generatedDescription: "A neat 3 Bed bungalow in a Gated community" },
  "commercial-to-let-nairobi-nairobi-kes-65-000-month": { title: "Hazina towers", description: "It's in a good location, it's clean and it's environment too", generatedTitle: "Commercial to Let in Nairobi, Nairobi  \u2014 KES 65,000/month", generatedDescription: "It's in a good location, it's clean and it's environment too" },
  "house-for-sale-nairobi-nairobi-kes-6-000-000": { title: "3 bedroom bungalow,Kiserian,Nairobi", description: "3 bedroom bungalow,ensuite in Kiserian,water electricity and WiFi available", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 6,000,000", generatedDescription: "3 bedroom bungalow,ensuite in Kiserian,water electricity and WiFi available" },
  "house-for-sale-nairobi-nairobi-kes-10-000-000-3": { title: "4 bedroom bungalow, Kiserian, Nairobi", description: "4 bedroom bungalow in Kiserian,200 meters from kiserian town, water electricity and WiFi available", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 10,000,000", generatedDescription: "4 bedroom bungalow in Kiserian,200 meters from kiserian town, water electricity and WiFi available" },
  "apartment-to-let-nairobi-nairobi-kes-22-000-month-2": { title: "2 bedroom house,Umoja II, Embakasi West", description: "2 bedroom house to let,in Umoja 2 kwa chief,Unity Court opposite Manmin church", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 22,000/month", generatedDescription: "2 bedroom house to let,in Umoja 2 kwa chief,Unity Court opposite Manmin church" },
  "apartment-to-let-nairobi-nairobi-kes-17-000-month-4": { title: "1 bedroom,Umoja II, Embakasi West", description: "1 bedroom house available at Umoja 2 (kwa chief) opposite manmin church", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 17,000/month", generatedDescription: "1 bedroom house available at Umoja 2 (kwa chief) opposite manmin church" },
  "house-for-sale-nairobi-nairobi-kes-3-500-000": { title: "3 bedroom house, Kiserian", description: "3 bedroom house,has electricity,water, WiFi, gazebo and outside toilet", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 3,500,000", generatedDescription: "3 bedroom house,has electricity,water, WiFi, gazebo and outside toilet" },
  "apartment-for-sale-nairobi-nairobi-kes-17-000-000": { title: "Six bedroom house, Orelai Kiserian", description: "It's a six bedroom house,with electricity,wifi and water available.2.5 km from tarmac road", generatedTitle: "Apartment for Sale in Nairobi, Nairobi  \u2014 KES 17,000,000", generatedDescription: "It's a six bedroom house,with electricity,wifi and water available.2.5 km from tarmac road" },
  "house-for-sale-nairobi-nairobi-kes-7-500-000": { title: "Four bedroom bungalow, Kiserian", description: "Four bedroom bungalow sitting on a quarter,water, electricity and WiFi", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 7,500,000", generatedDescription: "Four bedroom bungalow sitting on a quarter,water, electricity and WiFi" },
  "apartment-to-let-machakos-machakos-kes-12-000-month": { title: "2 Bed Apt in Machakos Town, Kathemboni", description: "2 Bed Apt on ground floor.", generatedTitle: "Apartment to Let in Machakos, Machakos  \u2014 KES 12,000/month", generatedDescription: "2 Bed Apt on ground floor." },
  "house-to-let-kitengela-kitengela-kes-40-000-month": { title: "3Bed maisonette at Muigai Estate, Kitengela", description: "3 bed maisonette in Kitengela Town, Muigai Estate , 300m from Namanga Rd", generatedTitle: "House to Let in Kitengela, Kitengela  \u2014 KES 40,000/month", generatedDescription: "3 bed maisonette in Kitengela Town, Muigai Estate , 300m from Namanga Rd" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-6": { title: "3Bed Maisonette @ Woodley", description: "3Bed maisonette with a dsq in a gated community of 40 units and near Adams Arcade. All amenities avaliable", generatedTitle: "House for Sale in Nairobi, Nairobi  \u2014 KES 20,000,000", generatedDescription: "3Bed maisonette with a dsq in a gated community of 40 units and near Adams Arcade. All amenities avaliable" },
  "house-to-let-kitengela-kitengela-kes-50-000-month": { title: "5 Bed Maisonette at Muigai Estate, Kitengela", description: "5 bed Maisonette at Muigai Estate, Kitengela, 300m from Namanga Rd", generatedTitle: "House to Let in Kitengela, Kitengela  \u2014 KES 50,000/month", generatedDescription: "5 bed Maisonette at Muigai Estate, Kitengela, 300m from Namanga Rd" },
  "land-for-sale-nairobi-nairobi-kes-80-000-000": { title: "Land at Karen hardy", description: "The land is located at Karen hardy and is 1 acre on red soil near giraffe centre.", generatedTitle: "Land for Sale in Nairobi, Nairobi  \u2014 KES 80,000,000", generatedDescription: "The land is located at Karen hardy and is 1 acre on red soil near giraffe centre." },
  "apartment-for-sale-isinya-kiserian-road-isinya-kiserian-road-kes-3-000-000": { title: "Land", description: "7 acrs land on sale at Isinya kiserian road 3km from Isinya town and 2km off Isinya kiserian road . land is subdivided into 1 acre each at 3m per acre", generatedTitle: "Apartment for Sale in Isinya Kiserian Road, Isinya kiserian road  \u2014 KES 3,000,000", generatedDescription: "7 acrs land on sale at Isinya kiserian road 3km from Isinya town and 2km off Isinya kiserian road . land is subdivided into 1 acre each at 3m per acre" },
  "apartment-for-sale-kitengela-nonkopir-kitengela-nonkopir-kes-1-700-000": { title: "commercial plots", description: "Variety plot on sale at naomkopir sameri 3km from kitengela KCB BANK@ 1.7m per plot", generatedTitle: "Apartment for Sale in Kitengela Nonkopir, kitengela nonkopir  \u2014 KES 1,700,000", generatedDescription: "Variety plot on sale at naomkopir sameri 3km from kitengela KCB BANK@ 1.7m per plot" },
  "house-for-sale-athiriver-athiriver-kes-45-000-000": { title: "7 Bed maisonette in Athi River", description: "7bedroom maisonette for sale on 1/2 acre at Athi River senior staff 500metres to mlolongo express way and 10minute drive to kitengela town@ 45m", generatedTitle: "House for Sale in Athiriver, Athiriver  \u2014 KES 45,000,000", generatedDescription: "7bedroom maisonette for sale on 1/2 acre at Athi River senior staff 500metres to mlolongo express way and 10minute drive to kitengela town@ 45m" },
  "house-for-sale-kitengela-kitengela-kes-5-500-000": { title: "3 bed residential house, Kitengela", description: "3 bedroom house on sale at kolopoi, 4km from kitengela town and 1km from kitengela Namanga highway. on size 50*100 plot", generatedTitle: "House for Sale in Kitengela, kitengela  \u2014 KES 5,500,000", generatedDescription: "3 bedroom house on sale at kolopoi, 4km from kitengela town and 1km from kitengela Namanga highway. on size 50*100 plot" },
  "land-for-sale-machakos-machakos-kes-2-400-000": { title: "4 acres at Malili", description: "Malili, 4 acres near Kilima Kiu hotel. Fertile land with a stream. Scenic area. 2.4 million per acre. With title deed.", generatedTitle: "Land for Sale in Machakos, Machakos  \u2014 KES 2,400,000", generatedDescription: "Malili, 4 acres near Kilima Kiu hotel. Fertile land with a stream. Scenic area. 2.4 million per acre. With title deed." },
  "apartment-for-sale-isinya-isinya-kes-3-000-000": { title: "land", description: "7 acres land on sale at isinya kiserian road 3km from isinya town and 2km off isinya kiserian road in a developed area @3m per acre slightly negotiable", generatedTitle: "Apartment for Sale in Isinya, isinya \u2014 KES 3,000,000", generatedDescription: "7 acres land on sale at isinya kiserian road 3km from isinya town and 2km off isinya kiserian road in a developed area @3m per acre slightly negotiable" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-7": { title: "Seasons Residence", description: "2 bedroom apartments for rent", generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 20,000/month", generatedDescription: "2 bedroom apartments for rent" },
  "land-for-sale-ngong-ngong-kes-7-500-000": { title: "Tulivu, Ngong quarter acres for sale", description: "TULIVU #ngong Enjoy Countryside Living while still within Nairobi Metropolis. 1/4 Acre serviced plots in a controlled gated community within the serene and picturesque slopes of Ngong Hills, along Masai road, 1.5kms from #Ngong Town. The estate has lush mature vegetation with live hedge to internal plot boundaries and is secured with masonry perimeter wall and razor wire. * 1/4 acre serviced plots * 54 units in a controlled development * Masai road, 1.5kms from Ngong Town * Masonry perimeter wall with razor wire * Live internal hedges AMENITIES: \u2022 Clubhouse with ample lawns. \u2022 Swimming pool. \u2022 Basketball court. \u2022 Borehole. \u2022 Future convenient/grocery store Payment Structure: Cash buyer - 7.5M 1yr period \u2013 8M www.mmwprojects.com info@mmwprojects.com", generatedTitle: "Land for Sale in Ngong, Ngong \u2014 KES 7,500,000", generatedDescription: "TULIVU #ngong Enjoy Countryside Living while still within Nairobi Metropolis. 1/4 Acre serviced plots in a controlled gated community within the serene and picturesque slopes of Ngong Hills, along Masai road, 1.5kms from #Ngong Town. The estate has lush mature vegetation with live hedge to internal plot boundaries and is secured with masonry perimeter wall and razor wire. * 1/4 acre serviced plots * 54 units in a controlled development * Masai road, 1.5kms from Ngong Town * Masonry perimeter wall with razor wire * Live internal hedges AMENITIES: \u2022 Clubhouse with ample lawns. \u2022 Swimming pool. \u2022 Basketball court. \u2022 Borehole. \u2022 Future convenient/grocery store Payment Structure: Cash buyer - 7.5M 1yr period \u2013 8M www.mmwprojects.com info@mmwprojects.com" },
  "land-for-sale-kitengela-kitengela-kes-4-500-000": { title: "100 x 100 Plot", description: "A plot in a well built and good neighbourhood in Muigai Estate , 200 m off Namanga Rd", generatedTitle: "Land for Sale in Kitengela, Kitengela  \u2014 KES 4,500,000", generatedDescription: "A plot in a well built and good neighbourhood in Muigai Estate , 200 m off Namanga Rd" },
  "house-for-sale-kitengela-kitengela-kes-11-000-000": { title: "3 bed bungalow in Muigai Estate", description: "3 Bed all ensuite, 300 m off Namanga Rd", generatedTitle: "House for Sale in Kitengela, Kitengela  \u2014 KES 11,000,000", generatedDescription: "3 Bed all ensuite, 300 m off Namanga Rd" },
  "house-for-sale-kitengela-kitengela-kes-12-000-000": { title: "Maisonette at Muigai Estate", description: "3 bed maisonette with SQ and a roof balcony in a gated community, 300m off Namanga Rd.", generatedTitle: "House for Sale in Kitengela, Kitengela  \u2014 KES 12,000,000", generatedDescription: "3 bed maisonette with SQ and a roof balcony in a gated community, 300m off Namanga Rd." },
  "land-for-sale-kisanju-kisanju-kes-10-000-000": { title: "10 acres", description: "10 acres land on sale at kissnju subdivided in 5 acre blocks @ 10m per acre", generatedTitle: "Land for Sale in Kisanju, kisanju \u2014 KES 10,000,000", generatedDescription: "10 acres land on sale at kissnju subdivided in 5 acre blocks @ 10m per acre" },
  "apartment-to-let-nairobi-nairobi-kes-45-month": { title: "3 Bedroom apt in South B.", description: null, generatedTitle: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 45/month", generatedDescription: "Apartment to Let in Nairobi, Nairobi  \u2014 KES 45/month. Contact the lister for details." },
  "land-for-sale-kyanzavi-kyanzavi-kes-7-500-000": { title: "4.5 acres at Donyo Sabuk", description: "4.5 acres with title prime land suitable for commercial and agricultural purposes.", generatedTitle: "Land for Sale in Kyanzavi, Kyanzavi  \u2014 KES 7,500,000", generatedDescription: "4.5 acres with title prime land suitable for commercial and agricultural purposes." },
  "land-for-sale-lamu-lamu-kes-1-000-000": { title: "land in Lamu", description: "10 acres arable land near the proposed Lamu Airport. shs 1M per acre", generatedTitle: "Land for Sale in Lamu, Lamu  \u2014 KES 1,000,000", generatedDescription: "10 acres arable land near the proposed Lamu Airport. shs 1M per acre" },
  "house-short-term-rental-nairobi-nairobi": { title: "2 bedroom Airbnb,Kaisa Gardens, kileleshwa", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-thika-thika": { title: "Cozy 1 bedroom Bnbs,Jomoko", description: null, generatedTitle: "House Short-Term Rental in Thika, Thika ", generatedDescription: "House Short-Term Rental in Thika, Thika . Contact the lister for details." },
  "house-short-term-rental-juja-juja": { title: "One bedroom Airbnb", description: null, generatedTitle: "House Short-Term Rental in Juja, Juja ", generatedDescription: "House Short-Term Rental in Juja, Juja . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-2": { title: "Fully furnished 1 bedroom,Ruaka", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-3": { title: "1 bedroom Airbnb,Kahawa west", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii": { title: "Airbnb available at getare kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-2": { title: "Air bnbs available at jogoo kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-3": { title: "Air bnbs available at nyamataro kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-4": { title: "Air bnbs available at Nyanchwa kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-5": { title: "Air bnbs available in keumbu Kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-4": { title: "1 bedroom Airbnb, Seasons,Kasarani", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-5": { title: "1 bedroom Airbnb, Lumumba drive, Roysambu", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-6": { title: "Air bnbs available at Nyanchwa kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-7": { title: "Air bnbs available in nyankongo kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-8": { title: "Airbnb available at minyinkwa kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-6": { title: "1 bedroom Airbnb,waiyaki way", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-7": { title: "1 bedroom Airbnb, Utawala", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "apartment-short-term-rental-nairobi-nairobi": { title: "Cozy studio in Kitengela", description: null, generatedTitle: "Apartment Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "Apartment Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-9": { title: "Airbnb at getare kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-10": { title: "Airbnb at keroka kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-11": { title: "Airbnb in nyanchwa kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-12": { title: "Airbnb at nyachenge kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-8": { title: "3 bedroom all ensuite, Kilimani", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-9": { title: "2 bedroom Airbnb, syokimau", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-10": { title: "1 bedroom apartment,Kilimani", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "apartment-short-term-rental-nairobi-nairobi-2": { title: "Budget studio apartment,kilimani", description: null, generatedTitle: "Apartment Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "Apartment Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-11": { title: "2 bedroom apartment,Hurlighurm", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-13": { title: "Airbnb available in nyankongo Kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-14": { title: "Airbnb available at mwembe kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-15": { title: "Airbnb available at nyatieko kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-16": { title: "Air bnbs available at suneka kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-17": { title: "Airbnb available in kisii nyanchwa", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-18": { title: "Airbnb available in kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-19": { title: "Airbnb available in kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-12": { title: "2 bedroom, Kilimani", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-13": { title: "2 bedroom in Kileleshwa", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-14": { title: "Airbnb in golden park apartments, kilimani", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-15": { title: "Classy 1 bedroom, kilimani,yaya center", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-20": { title: "Air bnbs at nyatieko kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-21": { title: "Air bnbs available at suneka kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-22": { title: "Air bnbs available at keroka kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-23": { title: "Air bnbs available at egesa kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-24": { title: "Air bnbs available at minyinkwa kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-25": { title: "Air bnbs available at milimani kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-26": { title: "Air bnbs available at nyamataro kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-kisii-kisii-27": { title: "Air bnbs at Nyanchwa kisii", description: null, generatedTitle: "House Short-Term Rental in Kisii, Kisii ", generatedDescription: "House Short-Term Rental in Kisii, Kisii . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-16": { title: "Comfy Airbnb in Kilimani", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nyeri-nyeri": { title: "Elegant 1 bedroom Airbnb", description: null, generatedTitle: "House Short-Term Rental in Nyeri, Nyeri ", generatedDescription: "House Short-Term Rental in Nyeri, Nyeri . Contact the lister for details." },
  "house-short-term-rental-kericho-kericho": { title: "Elegant one bedroom in Kericho", description: null, generatedTitle: "House Short-Term Rental in Kericho, Kericho ", generatedDescription: "House Short-Term Rental in Kericho, Kericho . Contact the lister for details." },
  "house-short-term-rental-othaya-othaya": { title: "Othaya Farm House", description: null, generatedTitle: "House Short-Term Rental in Othaya, Othaya ", generatedDescription: "House Short-Term Rental in Othaya, Othaya . Contact the lister for details." },
  "apartment-short-term-rental-nairobi-nairobi-3": { title: "Altra Modern studio,Balozi suites, South B", description: null, generatedTitle: "Apartment Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "Apartment Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-17": { title: "1 bedroom Airbnb in Utawala", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-mombasa-mombasa": { title: "Shan homes", description: null, generatedTitle: "House Short-Term Rental in Mombasa, Mombasa ", generatedDescription: "House Short-Term Rental in Mombasa, Mombasa . Contact the lister for details." },
  "house-short-term-rental-mombasa-mombasa-2": { title: "1 bedroom Airbnb,Nyali road", description: null, generatedTitle: "House Short-Term Rental in Mombasa, Mombasa ", generatedDescription: "House Short-Term Rental in Mombasa, Mombasa . Contact the lister for details." },
  "house-short-term-rental-eldoret-eldoret": { title: "Stylish Airbnb, Eldoret town", description: null, generatedTitle: "House Short-Term Rental in Eldoret, Eldoret ", generatedDescription: "House Short-Term Rental in Eldoret, Eldoret . Contact the lister for details." },
  "house-short-term-rental-mombasa-mombasa-3": { title: "Comfy Airbnb", description: null, generatedTitle: "House Short-Term Rental in Mombasa, Mombasa ", generatedDescription: "House Short-Term Rental in Mombasa, Mombasa . Contact the lister for details." },
  "house-short-term-rental-mombasa-mombasa-4": { title: "Comfy 1 bedroom Airbnb", description: null, generatedTitle: "House Short-Term Rental in Mombasa, Mombasa ", generatedDescription: "House Short-Term Rental in Mombasa, Mombasa . Contact the lister for details." },
  "apartment-short-term-rental-nairobi-nairobi-4": { title: "Stylish Studio,OJ, Membley", description: null, generatedTitle: "Apartment Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "Apartment Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-18": { title: "Cozy 1 bedroom, Roysambu, Thika road", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-19": { title: "Cozy 1 bedroom Airbnb", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-20": { title: "Cozy studios", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-21": { title: "Luxurious 1 bedroom Airbnb in Kilimani, Nairobi", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-22": { title: "BT Homestay Airbnb", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "apartment-short-term-rental-nairobi-nairobi-5": { title: "Cosy studio,Roysambu,Thika road", description: null, generatedTitle: "Apartment Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "Apartment Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "apartment-short-term-rental-nairobi-nairobi-6": { title: "Cosy studio in Lumumba Drive, TRM", description: null, generatedTitle: "Apartment Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "Apartment Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "house-short-term-rental-nairobi-nairobi-23": { title: "Cozy 3 bedroom", description: null, generatedTitle: "House Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "House Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "apartment-short-term-rental-nairobi-nairobi-7": { title: "Cozy studio south B", description: null, generatedTitle: "Apartment Short-Term Rental in Nairobi, Nairobi ", generatedDescription: "Apartment Short-Term Rental in Nairobi, Nairobi . Contact the lister for details." },
  "land-for-sale-chaka-chaka": { title: "1/8 Acre plot for sale,Chaka, Nyeri", description: null, generatedTitle: "Land for Sale in Chaka, Chaka", generatedDescription: "Land for Sale in Chaka, Chaka. Contact the lister for details." },
  "commercial-for-sale-chaka-town-chaka-town": { title: "50*100 commercial plots for sale,Chaka", description: null, generatedTitle: "Commercial for Sale in Chaka Town, Chaka town", generatedDescription: "Commercial for Sale in Chaka Town, Chaka town. Contact the lister for details." },
  "land-for-sale-karimi-area-sagana-karimi-area-sagana": { title: "1/8 Acre plot for sale,Sagana", description: null, generatedTitle: "Land for Sale in Karimi area,Sagana, Karimi area,Sagana", generatedDescription: "Land for Sale in Karimi area,Sagana, Karimi area,Sagana. Contact the lister for details." },
  "land-for-sale-rumuruti-rumuruti": { title: "1/8 acre plot for sale,Rumuruti", description: null, generatedTitle: "Land for Sale in Rumuruti, Rumuruti", generatedDescription: "Land for Sale in Rumuruti, Rumuruti. Contact the lister for details." },
  "land-for-sale-makuyu-makuyu": { title: "An acre plot for sale,Makuyu Muranga", description: null, generatedTitle: "Land for Sale in Makuyu, Makuyu", generatedDescription: "Land for Sale in Makuyu, Makuyu. Contact the lister for details." },
  "land-for-sale-membley-estate-ruiru-membley-estate-ruiru": { title: "Residential plot for sale, Membley Ruiru", description: null, generatedTitle: "Land for Sale in Membley Estate, Ruiru, Membley estate, ruiru", generatedDescription: "Land for Sale in Membley Estate, Ruiru, Membley estate, ruiru. Contact the lister for details." },
  "land-for-sale-sweetwaters-nanyuki-sweetwaters-nanyuki": { title: "1/8 Acre plot, Nanyuki", description: null, generatedTitle: "Land for Sale in Sweetwaters Nanyuki, Sweetwaters Nanyuki", generatedDescription: "Land for Sale in Sweetwaters Nanyuki, Sweetwaters Nanyuki. Contact the lister for details." },
  "land-for-sale-nanyuki-nanyuki": { title: "1/8 Acre plot for sale,Nanyuki", description: null, generatedTitle: "Land for Sale in Nanyuki, Nanyuki", generatedDescription: "Land for Sale in Nanyuki, Nanyuki. Contact the lister for details." },
  "land-for-sale-kambirwa-muranga-kambirwa-muranga": { title: "1/8 Acre for sale, Muranga", description: null, generatedTitle: "Land for Sale in Kambirwa, Muranga, Kambirwa, Muranga", generatedDescription: "Land for Sale in Kambirwa, Muranga, Kambirwa, Muranga. Contact the lister for details." },
  "land-for-sale-mirira-area-muranga-mirira-area-muranga": { title: "50 by 100 plot for sale, Muranga", description: null, generatedTitle: "Land for Sale in Mirira Area, Muranga, Mirira area, Muranga", generatedDescription: "Land for Sale in Mirira Area, Muranga, Mirira area, Muranga. Contact the lister for details." },
  "land-for-sale-kamiti-corner-ruiru-kamiti-corner-ruiru": { title: "1/4 acre fully serviced residential plot,Kamiti corner,Ruiru", description: null, generatedTitle: "Land for Sale in Kamiti Corner Ruiru, Kamiti corner Ruiru", generatedDescription: "Land for Sale in Kamiti Corner Ruiru, Kamiti corner Ruiru. Contact the lister for details." },
  "land-for-sale-mura-mura": { title: "2 acres for sale,Makuyu, Muranga county", description: null, generatedTitle: "Land for Sale in Mura, Mura", generatedDescription: "Land for Sale in Mura, Mura. Contact the lister for details." },
  "land-for-sale-masinga-masinga": { title: "50*100 Plots For Sale at Miangeni kithyoko- masinga subcounty", description: null, generatedTitle: "Land for Sale in Masinga, Masinga", generatedDescription: "Land for Sale in Masinga, Masinga. Contact the lister for details." },
  "land-for-sale-ngarua-ngarua": { title: "Acre for sale,Ng'arua, Nyahururu", description: null, generatedTitle: "Land for Sale in Ng'arua, Ng'arua", generatedDescription: "Land for Sale in Ng'arua, Ng'arua. Contact the lister for details." },
  "land-for-sale-kieni-solio-kieni-solio": { title: "Acre plot for sale,Kieni Solio", description: null, generatedTitle: "Land for Sale in Kieni Solio, Kieni Solio", generatedDescription: "Land for Sale in Kieni Solio, Kieni Solio. Contact the lister for details." },
  "land-for-sale-nyeri-tetu-nyeri-tetu": { title: "Land for sale,Tetu,Nyeri", description: null, generatedTitle: "Land for Sale in Nyeri Tetu, Nyeri Tetu", generatedDescription: "Land for Sale in Nyeri Tetu, Nyeri Tetu. Contact the lister for details." },
  "land-for-sale-mukurweini-mukurweini": { title: "Prime 1 acre for sale,Mukurweini", description: null, generatedTitle: "Land for Sale in Mukurweini, Mukurweini", generatedDescription: "Land for Sale in Mukurweini, Mukurweini. Contact the lister for details." },
  "land-for-sale-along-gatitu-maruguru-road-along-gatitu-maruguru-road": { title: "Prime Residential 50 by 100 plot for sale,Gatitu,Nyeri", description: null, generatedTitle: "Land for Sale in Along Gatitu-Maruguru Road, Along Gatitu-Maruguru road", generatedDescription: "Land for Sale in Along Gatitu-Maruguru Road, Along Gatitu-Maruguru road. Contact the lister for details." },
  "land-for-sale-utawala-utawala": { title: "100*100 plots for sale, Utawala", description: null, generatedTitle: "Land for Sale in Utawala, Utawala", generatedDescription: "Land for Sale in Utawala, Utawala. Contact the lister for details." },
  "land-for-sale-kiawara-kiawara": { title: "1/8 Acre Kiawara Plot for sale", description: null, generatedTitle: "Land for Sale in Kiawara, Kiawara", generatedDescription: "Land for Sale in Kiawara, Kiawara. Contact the lister for details." },
  "land-for-sale-nanyuki-nanyuki-2": { title: "1/8 Acre plot for sale,Nanyuki", description: null, generatedTitle: "Land for Sale in Nanyuki, Nanyuki", generatedDescription: "Land for Sale in Nanyuki, Nanyuki. Contact the lister for details." },
  "land-for-sale-diani-diani": { title: "50*100 plots for sale,Diani", description: null, generatedTitle: "Land for Sale in Diani, Diani", generatedDescription: "Land for Sale in Diani, Diani. Contact the lister for details." },
  "land-for-sale-kitengela-kitengela": { title: "50*100 Prime Plots For sale, Kitengela", description: null, generatedTitle: "Land for Sale in Kitengela, Kitengela", generatedDescription: "Land for Sale in Kitengela, Kitengela. Contact the lister for details." },
  "land-for-sale-malindi-malindi": { title: "Kakoneni Acres for sale, Malindi", description: null, generatedTitle: "Land for Sale in Malindi, Malindi", generatedDescription: "Land for Sale in Malindi, Malindi. Contact the lister for details." },
  "land-for-sale-malindi-malindi-2": { title: "50*100 Beach Plot,Ocean view, Malindi", description: null, generatedTitle: "Land for Sale in Malindi, Malindi", generatedDescription: "Land for Sale in Malindi, Malindi. Contact the lister for details." },
  "land-for-sale-dakacha-malindi-dakacha-malindi": { title: "Land for sale in Dakacha,Malindi", description: null, generatedTitle: "Land for Sale in Dakacha Malindi, Dakacha Malindi", generatedDescription: "Land for Sale in Dakacha Malindi, Dakacha Malindi. Contact the lister for details." },
  "land-for-sale-matuu-matuu": { title: "1/8 acre for sale,Kivandini,Matuu", description: null, generatedTitle: "Land for Sale in Matuu, Matuu", generatedDescription: "Land for Sale in Matuu, Matuu. Contact the lister for details." },
  "land-for-sale-kanthuni-kanthuni": { title: "1 acre for sale,Kanthuni,Makueni", description: null, generatedTitle: "Land for Sale in Kanthuni, Kanthuni", generatedDescription: "Land for Sale in Kanthuni, Kanthuni. Contact the lister for details." },
  "land-for-sale-makindu-makueni-makindu-makueni": { title: "1 acre for sale,Makindu, Makueni", description: null, generatedTitle: "Land for Sale in Makindu,Makueni, Makindu,Makueni", generatedDescription: "Land for Sale in Makindu,Makueni, Makindu,Makueni. Contact the lister for details." },
  "land-for-sale-muranga-muranga": { title: "Muranga/Mirira area,1/8 Acre for sale", description: null, generatedTitle: "Land for Sale in Muranga, Muranga", generatedDescription: "Land for Sale in Muranga, Muranga. Contact the lister for details." },
  "land-for-sale-muranga-muranga-2": { title: "1/8 Acre land for sale,Muranga", description: null, generatedTitle: "Land for Sale in Muranga, Muranga", generatedDescription: "Land for Sale in Muranga, Muranga. Contact the lister for details." },
  "land-for-sale-mombasa-mombasa": { title: "Greenwood, Nyali, 2.7 acres", description: null, generatedTitle: "Land for Sale in Mombasa, Mombasa ", generatedDescription: "Land for Sale in Mombasa, Mombasa . Contact the lister for details." },
  "land-for-sale-kisumu-kisumu": { title: "Lakeview land for sale,Paga Beach,Kisumu", description: null, generatedTitle: "Land for Sale in Kisumu, Kisumu", generatedDescription: "Land for Sale in Kisumu, Kisumu. Contact the lister for details." },
  "house-for-sale-nairobi-nairobi": { title: "Joska", description: null, generatedTitle: "House for Sale in Nairobi, Nairobi ", generatedDescription: "House for Sale in Nairobi, Nairobi . Contact the lister for details." },
  "house-for-sale-mombasa-road-mombasa-road": { title: "Lukenya Girls High school area", description: null, generatedTitle: "House for Sale in Mombasa Road, Mombasa Road ", generatedDescription: "House for Sale in Mombasa Road, Mombasa Road . Contact the lister for details." },
  "land-for-sale-marina-marina": { title: "1/8 acre, laikipia plot for sale, Nyeri-Nanyuki highway.", description: null, generatedTitle: "Land for Sale in Marina, Marina", generatedDescription: "Land for Sale in Marina, Marina. Contact the lister for details." },
  "land-for-sale-nyeri-nanyuki-highway-nyeri-nanyuki-highway": { title: "1/8 acre,Chaka,Nyeri-Nanyuki highway", description: null, generatedTitle: "Land for Sale in Nyeri-Nanyuki Highway, Nyeri-Nanyuki highway ", generatedDescription: "Land for Sale in Nyeri-Nanyuki Highway, Nyeri-Nanyuki highway . Contact the lister for details." },
  "house-for-sale-solio-village-4-laikipia-solio-village-4-laikipia": { title: "Solio village,Nyeri-Nyahururu highway", description: null, generatedTitle: "House for Sale in Solio Village 4,laikipia, Solio village 4,laikipia ", generatedDescription: "House for Sale in Solio Village 4,laikipia, Solio village 4,laikipia . Contact the lister for details." },
  "house-for-sale-malindi-malindi": { title: "Airport view Garden", description: null, generatedTitle: "House for Sale in Malindi, Malindi ", generatedDescription: "House for Sale in Malindi, Malindi . Contact the lister for details." },
  "house-for-sale-matuu-matuu": { title: "Shiloh Garden", description: null, generatedTitle: "House for Sale in Matuu, Matuu ", generatedDescription: "House for Sale in Matuu, Matuu . Contact the lister for details." },
  "house-for-sale-kilimambogo-kilimambogo": { title: "Tulivu Garden Phase 5", description: null, generatedTitle: "House for Sale in Kilimambogo, Kilimambogo ", generatedDescription: "House for Sale in Kilimambogo, Kilimambogo . Contact the lister for details." },
  "house-for-sale-juja-juja": { title: "Bliss Garden phase 8", description: null, generatedTitle: "House for Sale in Juja, Juja ", generatedDescription: "House for Sale in Juja, Juja . Contact the lister for details." },
  "land-for-sale-nyeri-nyeri": { title: "Land half acre", description: null, generatedTitle: "Land for Sale in Nyeri, Nyeri ", generatedDescription: "Land for Sale in Nyeri, Nyeri . Contact the lister for details." },
  "land-for-sale-malindi-malindi-3": { title: "Prime land,in acres, in Malindi", description: null, generatedTitle: "Land for Sale in Malindi, Malindi", generatedDescription: "Land for Sale in Malindi, Malindi. Contact the lister for details." },
  "land-for-sale-matuu-matuu-2": { title: "50 by 100 Prime Plots,Matuu", description: null, generatedTitle: "Land for Sale in Matuu, Matuu", generatedDescription: "Land for Sale in Matuu, Matuu. Contact the lister for details." },
  "land-for-sale-kitengela-reserve-kitengela-reserve": { title: "land", description: null, generatedTitle: "Land for Sale in Kitengela Reserve, kitengela reserve ", generatedDescription: "Land for Sale in Kitengela Reserve, kitengela reserve . Contact the lister for details." },
  "house-for-sale-kisanju-kisanju": { title: "title", description: null, generatedTitle: "House for Sale in Kisanju, kisanju ", generatedDescription: "House for Sale in Kisanju, kisanju . Contact the lister for details." },
  "house-for-sale-kitengela-kitengela": { title: "Muigai Estate, Kitengela", description: null, generatedTitle: "House for Sale in Kitengela, Kitengela ", generatedDescription: "House for Sale in Kitengela, Kitengela . Contact the lister for details." },
  "land-for-sale-kitengela-kitengela-2": { title: "Plot at Muigai Estate", description: null, generatedTitle: "Land for Sale in Kitengela, Kitengela ", generatedDescription: "Land for Sale in Kitengela, Kitengela . Contact the lister for details." },
  "apartment-to-let-githurai-45-nairobi-kes-6-500-month": { title: "Bedsitter to let, Githurai 45", description: null, generatedTitle: "Apartment to Let in Githurai 45, Nairobi \u2014 KES 6,500/month", generatedDescription: "Spacious bedsitter to let Electricity by tokens Ample parking Water 24/7" },
  "apartment-to-let-kasarani-nairobi-kes-14-000-month": { title: "1 bedroom to let, mwiki Kasarani", description: null, generatedTitle: "Apartment to Let in Kasarani, Nairobi \u2014 KES 14,000/month", generatedDescription: "Spacious one bedroom to let Water available 24/7 Wifi cables accessible Parking No viewing fee" },
  "apartment-to-let-syokimau-nairobi-kes-120-000-month": { title: "3 bedroom apartments to let, syokimau", description: null, generatedTitle: "Apartment to Let in Syokimau, Nairobi \u2014 KES 120,000/month", generatedDescription: "Master ensuite, ample parking Pets allowed Equipped gym Swimming pool Children playing area Back up generator Cctv surveillance Community shop" },
  "house-for-sale-kitisuru-nairobi-kes-100-000-000": { title: "5 bedroom house for sale, Kitisuru", description: null, generatedTitle: "House for Sale in Kitisuru, Nairobi \u2014 KES 100,000,000", generatedDescription: "5 bedroom all ensuite spacious and elegant designed 2 fireplaces Solar powered home Solar heated water with overhead storage tanks" },
  "house-to-let-kitisuru-nairobi-kes-250-000-month": { title: "4 bedroom all ensuite to let, kitisuru", description: null, generatedTitle: "House to Let in Kitisuru, Nairobi \u2014 KES 250,000/month", generatedDescription: "It's located in high end with top security International schools nearby In a gated community Magnificent interior finishing Best modern kitchen All bedroom ensuite" },
  "house-to-let-utawala-nairobi-kes-20-000-month": { title: "2 BEDROOMS TO LET UTAWALA-AIRWAYS", description: null, generatedTitle: "House to Let in Utawala, Nairobi \u2014 KES 20,000/month", generatedDescription: "2 Spacious Bedrooms Comfortable living room Modern Kitchen Clean Bathroom 24/7 Water Supply Ample Parking Secure Environment" },
  "apartment-to-let-utawala-nairobi-kes-14-000-month": { title: "One bedroom to let Utawala, Shooters", description: null, generatedTitle: "Apartment to Let in Utawala, Nairobi \u2014 KES 14,000/month", generatedDescription: "3 Minutes walk to main road Shooters stage water available 24/7" },
  "house-for-sale-ruiru-kiambu-kes-25-000-000": { title: "3-bedroom, Ruiru Mugutha", description: null, generatedTitle: "House for Sale in Ruiru, Kiambu \u2014 KES 25,000,000", generatedDescription: "3-bedrooms all en-suite Sitted on a 40 by 80 plot Serene neighborhood" },
  "house-to-let-ruiru-kiambu-kes-250-000-month": { title: "4-bedroom, Ruiru Mugutha", description: null, generatedTitle: "House to Let in Ruiru, Kiambu \u2014 KES 250,000/month", generatedDescription: "4-bedroom all en-suite Spacious Ample parking space" },
  "house-to-let-utawala-nairobi-kes-15-000-month": { title: "1 BEDROOM TO LET AIRWAYS UTAWALA", description: null, generatedTitle: "House to Let in Utawala, Nairobi \u2014 KES 15,000/month", generatedDescription: "NEWLY BUILT 1 BEDROOM TO LET IN A SEMI_OWN COMPOUND LOCATED IN AIRWAYS UTAWALA" },
  "apartment-to-let-syokimau-nairobi-kes-150-000-month": { title: "4 bedroom all ensuite plus DSQ to let, Syokimau", description: null, generatedTitle: "Apartment to Let in Syokimau, Nairobi \u2014 KES 150,000/month", generatedDescription: "4 bedroom all ensuite with a DSQ for rent Only 8 units in the compound 2 levels with flat roof top 4 bedroom all ensuite Family room Self contained DSQ 4 parking slots" },
  "apartment-to-let-syokimau-nairobi-kes-65-000-month": { title: "3 bedroom Master ensuite, Syokimau", description: null, generatedTitle: "Apartment to Let in Syokimau, Nairobi \u2014 KES 65,000/month", generatedDescription: "3 bedroom Master ensuite Spacious master bedroom with walk in closet Garden with grass and flowers 3 parking space 24 hours manned security in the gate" },
  "apartment-to-let-utawala-nairobi-kes-60-000-month": { title: "4 bedroom bungalow to let, utawala", description: null, generatedTitle: "Apartment to Let in Utawala, Nairobi \u2014 KES 60,000/month", generatedDescription: "Own compound Master ensuite Walk in closet Sitting at a 50 by 100 plot" },
  "apartment-to-let-utawala-nairobi-kes-45-000-month": { title: "Modern 3 bedroom house to let,Utawala", description: null, generatedTitle: "Apartment to Let in Utawala, Nairobi \u2014 KES 45,000/month", generatedDescription: "Compound of a few Gated community Well lit Very spacious Master ensuite" },
  "apartment-to-let-umoja-nairobi-kes-18-000-month": { title: "1 bedroom to let, Umoja innercore", description: null, generatedTitle: "Apartment to Let in Umoja, Nairobi \u2014 KES 18,000/month", generatedDescription: "Gated community Water available 24/7 Wifi network available Electricity is by tokens" },
  "apartment-to-let-umoja-2-nairobi-kes-17-000-month": { title: "1 bedroom to let,Umoja 2", description: null, generatedTitle: "Apartment to Let in Umoja 2, Nairobi \u2014 KES 17,000/month", generatedDescription: "Spacious 1 bedroom to let Security Water 24/7" },
  "house-for-sale-kamiti-road-nairobi-kes-26-000-000": { title: "4 bedroom villa, Kamiti road", description: null, generatedTitle: "House for Sale in Kamiti Road, Nairobi \u2014 KES 26,000,000", generatedDescription: "Sitting on a 50 by 100 plot 4 spacious ensuite bedroom Sparkling swimming pool Staff quarters Ample outdoor space" },
  "apartment-to-let-utawala-nairobi-kes-50-000-month": { title: "5 bedroom house to let, utawala", description: null, generatedTitle: "Apartment to Let in Utawala, Nairobi \u2014 KES 50,000/month", generatedDescription: "All bedroom ensuite Spacious kitchen Walk in closet Pantry and separate dining Ample parking Cctv surveillance Clean water available" },
  "house-for-sale-muthaiga-nairobi-kes-250-000-000": { title: "4-bedroom, Old Muthaiga, Nairobi", description: null, generatedTitle: "House for Sale in Muthaiga, Nairobi \u2014 KES 250,000,000", generatedDescription: "4-bedroom, all en-suite Detached DSQ 1/2 acre of mature landscaped garden Elegant, classic architecture Ample parking space" },
  "house-for-sale-nanyuki-laikipia-kes-30-000-000": { title: "4-bedroom, Muthaiga Nanyuki", description: null, generatedTitle: "House for Sale in Nanyuki, Laikipia \u2014 KES 30,000,000", generatedDescription: "4-bedroom, all en-suite and quite spacious Spacious kitchen with a pantry Parking for 2 cars Sitting on a 1/8 of an acre Access to 20,000l of water storage" },
  "apartment-to-let-suneka-kisii-kes-10-000-month": { title: "Two bedroom apartment for rent in kisii suneka", description: null, generatedTitle: "Apartment to Let in Suneka, Kisii \u2014 KES 10,000/month", generatedDescription: "Two bedroom apartment for rent at suneka kisii, spacious rooms,spacious bathrooms,car parking,play ground for kids,water, electricity available and security is guaranteed" },
  "house-for-sale-muthaiga-nairobi-kes-240-500-000": { title: "5-bedroom, Old Muthaiga", description: null, generatedTitle: "House for Sale in Muthaiga, Nairobi \u2014 KES 240,500,000", generatedDescription: "5-bedroom all en-suite Walk-in closet 2DSQ Laundry room Designated dinning area Ample parking of more than 10 cars" },
  "house-for-sale-ruiru-kiambu-kes-13-600-000": { title: "4-bedroom, Ruiru off bypass", description: null, generatedTitle: "House for Sale in Ruiru, Kiambu \u2014 KES 13,600,000", generatedDescription: "4-bedroom all en-suite Family room A rooftop terrace Semi-open plan kitchen A 3 acres in shared social amenities" },
  "apartment-to-let-ruiru-nairobi-kes-7-500-month": { title: "Bedsitter, Ruiru bypass", description: null, generatedTitle: "Apartment to Let in Ruiru, Nairobi \u2014 KES 7,500/month", generatedDescription: "Bedsitter Water available" },
  "apartment-to-let-kawangware-nairobi-kes-7-500-month": { title: "Bedsitter Kawangware", description: null, generatedTitle: "Apartment to Let in Kawangware, Nairobi \u2014 KES 7,500/month", generatedDescription: "Bedsitter 7500 per month Water available" },
  "apartment-to-let-ngara-nairobi-kes-11-000-month": { title: "1-bedroom, Ngara", description: null, generatedTitle: "Apartment to Let in Ngara, Nairobi \u2014 KES 11,000/month", generatedDescription: "I bedroom Spacious Water is available" },
  "apartment-to-let-around-kisii-university-kisii-kes-18-000-month": { title: "Two bedroom for rent in kisii", description: null, generatedTitle: "Apartment to Let in Around Kisii University, Kisii \u2014 KES 18,000/month", generatedDescription: "Two bedroom apartment in kisii university kisii,ample car parking, electricity and 24 hr water available, spacious kitchen, spacious bedrooms and bathroom" },
  "apartment-to-let-umoja-2-nairobi-kes-25-000-month": { title: "2 bedroom to let, Umoja 2", description: null, generatedTitle: "Apartment to Let in Umoja 2, Nairobi \u2014 KES 25,000/month", generatedDescription: "Spacious Cctv surveillance Ample parking Natural light" },
  "apartment-to-let-utawala-shopping-mall-nairobi-kes-18-000-month": { title: "2 bedroom to let,Utawala", description: null, generatedTitle: "Apartment to Let in Utawala Shopping Mall, Nairobi \u2014 KES 18,000/month", generatedDescription: "Spacious unit Modern finishing Excellent natural light Fiber internet available Clean water supply" },
  "house-to-let-nyankongo-kisii-kes-30-000-month": { title: "House for rent in kisii", description: null, generatedTitle: "House to Let in Nyankongo, Kisii \u2014 KES 30,000/month", generatedDescription: "House for rent in kisii nyankongo,ample parking,space for setting a kitchen,water,electrity available, security guaranteed" },
  "apartment-to-let-fedha-nairobi-kes-16-000-month": { title: "Bedsitter to let,Fedha Estate", description: null, generatedTitle: "Apartment to Let in Fedha, Nairobi \u2014 KES 16,000/month", generatedDescription: "Lift available Modern finishing Spacious rooms Modern kitchen cabinets Clean water available 24/7" },
  "apartment-to-let-utawala-nairobi-kes-30-000-month": { title: "2 bedroom Master ensuite to Let,Utawala", description: null, generatedTitle: "Apartment to Let in Utawala, Nairobi \u2014 KES 30,000/month", generatedDescription: "Master ensuite Spacious kitchen Well lit and airy rooms Secure gated community Ample parking" },
  "house-for-sale-runda-nairobi-kes-150-000-000": { title: "Elegant 4 bedroom all ensuite villas, Runda", description: null, generatedTitle: "House for Sale in Runda, Nairobi \u2014 KES 150,000,000", generatedDescription: "4 spacious bedrooms all ensuite Self contained SQ Fully fitted modern kitchen Private lift Full backup generator Located in secure and serene environment" },
  "house-for-sale-kahawa-sukari-nairobi-kes-43-000-000": { title: "5 bedroom modern house,kahawa Sukari", description: null, generatedTitle: "House for Sale in Kahawa Sukari, Nairobi \u2014 KES 43,000,000", generatedDescription: "5 spacious bedrooms 2 self contained SQ Large compound with ample parking Secure and ideal for family set up Proximity to major schools, shopping center and transport links" },
  "house-for-sale-karen-nairobi-kes-600-000-000": { title: "Karen 5-bedroom, 6-bedroom", description: null, generatedTitle: "House for Sale in Karen, Nairobi \u2014 KES 600,000,000", generatedDescription: "5-bedroom and 6-bedroom 2 houses next to each other Total bedrooms 11 All en-suite Modern and exquisite finishes" },
  "house-for-sale-karen-nairobi-kes-200-000-000": { title: "Karen 4- bedroom", description: null, generatedTitle: "House for Sale in Karen, Nairobi \u2014 KES 200,000,000", generatedDescription: "4-bedroom all en-suite 2 rooms DSQ Modern and exquisite finishes" },
  "house-to-let-lavington-nairobi-kes-450-000-month": { title: "Lavington 5-bedroom villa", description: null, generatedTitle: "House to Let in Lavington, Nairobi \u2014 KES 450,000/month", generatedDescription: "5-bedroom 4- bedroom all en-suite 2-bedroom Walk in closet Study room DSQ" },
  "house-to-let-loresho-nairobi-kes-420-000-month": { title: "Loresho 4-bedroom bungalow", description: null, generatedTitle: "House to Let in Loresho, Nairobi \u2014 KES 420,000/month", generatedDescription: "4 bedrooms All en-suite" },
  "apartment-to-let-jogoo-kisii-kes-10-000-month": { title: "Two bedroom apartment at jogoo kisii", description: null, generatedTitle: "Apartment to Let in Jogoo, Kisii \u2014 KES 10,000/month", generatedDescription: "Two bedroom apartment at jogoo,ample parking,spacious,electricity, water available" },
  "house-to-let-kenyatta-road-off-thika-super-highway-nairobi-kes-120-000-month": { title: "4 bedroom masionette to let, Kenyatta road", description: null, generatedTitle: "House to Let in Kenyatta Road,off Thika Super Highway, Nairobi \u2014 KES 120,000/month", generatedDescription: "In a gated community On a 50 by 100 plot Cabro paved driveways Intercom systems Open kitchen Near malls and schools" },
  "house-for-sale-ruiru-nairobi-kes-16-000-000": { title: "Modern 3 bedroom bungalow,Ruiru", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 16,000,000", generatedDescription: "Located just 4km from Ruiru town 3 bedroom all ensuite Spacious ensuite servant quater Flat roof design Packing space for 2 cars" },
  "apartment-to-let-nyambera-kisii-kes-7-000-month": { title: "One bedroom for rent in nyambera kisii", description: null, generatedTitle: "Apartment to Let in Nyambera, Kisii \u2014 KES 7,000/month", generatedDescription: "One bedroom for rent near nyambera primary school, security,water and electricity is available" },
  "apartment-to-let-kiogoro-kisii-kes-8-500-month": { title: "One bedroom for rent at kiogoro kisii", description: null, generatedTitle: "Apartment to Let in Kiogoro, Kisii \u2014 KES 8,500/month", generatedDescription: "One bedroom for rent at kiogoro,water available,the house is spacious, security and water is available" },
  "apartment-to-let-nyamataro-kisii-kes-8-000-month": { title: "One bedroom for rent in nyamataro kisii", description: null, generatedTitle: "Apartment to Let in Nyamataro, Kisii \u2014 KES 8,000/month", generatedDescription: "One bedroom for rent in nyamataro kisii,ample parking, security available and water" },
  "apartment-to-let-githunguri-utawala-kes-10-000-month": { title: "1 bedroom to let, Githunguri Utawala", description: null, generatedTitle: "Apartment to Let in Githunguri, Utawala \u2014 KES 10,000/month", generatedDescription: "Secure compound Water available 24/7" },
  "house-for-sale-kingongo-nyeri-kes-350-000-000": { title: "Maisonette for sale,Nyeri,kingongo", description: null, generatedTitle: "House for Sale in Kingongo, Nyeri \u2014 KES 350,000,000", generatedDescription: "This massive maisonette contains of 17 rooms. Ideal for both residential and commercial use It's is located just 5 minutes drive from Nyeri town. Sitting on an acre piece of land" },
  "apartment-for-sale-ruiru-nairobi-kes-110-000-000": { title: "Flat for sale,Kamakis", description: null, generatedTitle: "Apartment for Sale in Ruiru, Nairobi \u2014 KES 110,000,000", generatedDescription: "Consists of 38 units of one bedroom each 25k per unit Total income per month 950k. Its fully occupied. Selling price 110M slightly negotiable" },
  "apartment-for-sale-parklands-nairobi-kes-450-000-000": { title: "Prime Parklands Commercial Property for sale", description: null, generatedTitle: "Apartment for Sale in Parklands, Nairobi \u2014 KES 450,000,000", generatedDescription: "1. Basement + ground floor ample secure car parking 2.Lift installed for convenience 3.Tourching a tarmac road 4. Direct frontage rooftop which has executive sitting area with provisions for restaurant and FULL Nairobi City skyline view 5. Title:Leasehold -Title ready 6.Plot size: Slightly bigger than 1/8 Acre 7.Walking distance to Nairobi CBD 8.CURRENT PERFORMANCE: 31 units of 2 bedroom @ 55,000 and 10 units of 3 bedroom @65,000 TOTAL MONTHLY INCOME:2,355,000 when fully tenanted" },
  "house-for-sale-ruiru-nairobi-kes-19-000-000": { title: "3 bedroom all ensuite,Ruiru Matinga", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 19,000,000", generatedDescription: "3 bedroom all ensuite Well fit rooms Modern finishing and elegant interiors Stylish gypsum ceiling Fitted kitchen cabinets Modern interior and exterior lighting" },
  "house-for-sale-donholm-estate-nairobi-kes-20-000-000": { title: "5 bedroom all ensuite,Donholm estate", description: null, generatedTitle: "House for Sale in Donholm Estate, Nairobi \u2014 KES 20,000,000", generatedDescription: "5 bedroom all ensuite located and Donholm estate With spacious lounge with natural light Separate dining area Fully fitted modern kitchen Laundry area Front yard and back yard" },
  "apartment-for-sale-kirigiti-kiambu-kes-65-000-000": { title: "Newly built apartments for sale,kirigiti, Kiambu", description: null, generatedTitle: "Apartment for Sale in Kirigiti, Kiambu \u2014 KES 65,000,000", generatedDescription: "It consist of; 8 units 2 bedrooms 12 units 1 bedrooms 4 units bedsitters Parking space available for 20 cars Bank finance accepted" },
  "house-for-sale-ruiru-nairobi-kes-25-000-000": { title: "5 bedroom all ensuite, Ruiru", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 25,000,000", generatedDescription: "5 bedroom all ensuite in Ruiru Just minutes from Thika road Sitting in a 50 by 100 plot Modern open kitchen Spacious lodge and separate dining room Roof top terrace with pergola and sitting area" },
  "apartment-to-let-syokimau-nairobi-kes-35-000-month": { title: "3 bedroom Syokimau", description: null, generatedTitle: "Apartment to Let in Syokimau, Nairobi \u2014 KES 35,000/month", generatedDescription: "3-bedroom Spacious unit Ample parking space Installed instant shower Closed inbuilt wardrobes Airy and well naturally lit" },
  "apartment-to-let-kabete-kiambu-kes-40-000-month": { title: "Lower-Kabete 3 bedroom", description: null, generatedTitle: "Apartment to Let in Kabete, Kiambu \u2014 KES 40,000/month", generatedDescription: "3 bedroom Ample parking space Installed instant shower Closed inbuilt wardrobes Spacious unit Airy and well naturally lit Clean water supply" },
  "house-to-let-lavington-nairobi-kes-260-000-month": { title: "Lavington 4 Bedroom Townhouse to Let", description: null, generatedTitle: "House to Let in Lavington, Nairobi \u2014 KES 260,000/month", generatedDescription: "An executive 4-bedroom townhouse to let Located in the leafy suburbs of Lavington In a gated and controlled community In a compound of just 5 units All bedrooms are en-suite Has a detached servant quarter Well-manicured private garden Sufficient water supply and storage Ample parking In a secure and serene environment" },
  "apartment-to-let-umoja-1-nairobi-kes-10-000-month": { title: "1 bedroom to let, Umoja 1", description: null, generatedTitle: "Apartment to Let in Umoja 1, Nairobi \u2014 KES 10,000/month", generatedDescription: "Secure compound Ample parking Water available 24/7 Rooms well lit" },
  "apartment-to-let-kiserian-nairobi-kes-5-500-month": { title: "Bedsitter to let, Kiserian town", description: null, generatedTitle: "Apartment to Let in Kiserian, Nairobi \u2014 KES 5,500/month", generatedDescription: "Bedsitter to let in Kiserian town behind cooperative bank With fresh water and tight security Free WiFi Ample parking" },
  "apartment-to-let-kilifi-town-behind-naivas-kilifi-kes-9-000-month": { title: "1 bedroom to let,Kilifi", description: null, generatedTitle: "Apartment to Let in Kilifi Town Behind Naivas, Kilifi \u2014 KES 9,000/month", generatedDescription: "1 bedroom to let With fresh water Security and free WiFi Ample parking" },
  "house-to-let-kenyatta-road-off-thika-super-highway-nairobi-kes-120-000-month-2": { title: "4 bedroom all ensuite to let, Kenyatta road", description: null, generatedTitle: "House to Let in Kenyatta Road,off Thika Super Highway, Nairobi \u2014 KES 120,000/month", generatedDescription: "Own compound in a gated community Own perimeter wall and gate Sit on a 50 by 100 plot Near a mall Modern open kitchen" },
  "house-for-sale-kenyatta-road-off-thika-super-highway-nairobi-kes-14-000-000": { title: "3 bedroom all ensuite Kenyatta road", description: null, generatedTitle: "House for Sale in Kenyatta Road,off Thika Super Highway, Nairobi \u2014 KES 14,000,000", generatedDescription: "3 bedroom all ensuite sitting in a 50 by 100 plot Gated community Near malls Open kitchen Ensuite DSQ" },
  "house-to-let-minyinkwa-kisii-kes-2-500-month": { title: "Single rooms for rent", description: null, generatedTitle: "House to Let in Minyinkwa, Kisii \u2014 KES 2,500/month", generatedDescription: "Single rooms for rent" },
  "apartment-to-let-skuta-nyeri-kes-5-000-month": { title: "Bedsitter to let,Skuta, Nyeri", description: null, generatedTitle: "Apartment to Let in Skuta, Nyeri \u2014 KES 5,000/month", generatedDescription: "Bedsitter in Skuta near oil Com Ample parking Free wifi Extension from main house but has own compound Token electricity Laundry area" },
  "house-to-let-skuta-nyeri-kes-20-000-month": { title: "Modern and Spacious 3 bedroom house to let", description: null, generatedTitle: "House to Let in Skuta, Nyeri \u2014 KES 20,000/month", generatedDescription: "3 bedroom to let in skuta near oil Com Own compound Electric fence instant installed hot shower Laundry area Token electricity All bedroom ensuite" },
  "house-for-sale-chaka-nyeri-kes-4-500-000": { title: "3 bedroom house,Chaka, Nyeri", description: null, generatedTitle: "House for Sale in Chaka, Nyeri \u2014 KES 4,500,000", generatedDescription: "3 bedroom house, hidden roof for sale in Chaka town, Nyeri county Sitting on an 1/8 Water and electricity connected Secure and peaceful environment" },
  "house-for-sale-eldoret-city-kericho-kes-10-000-000": { title: "3 bedroom house in Kericho", description: null, generatedTitle: "House for Sale in Eldoret City, Kericho \u2014 KES 10,000,000", generatedDescription: "3 bedroom house sitting on 1/4 an acre Ideal for family residential All social amenities available It's about 500 meters off southern bypass road" },
  "house-to-let-kiambu-road-nairobi-kes-300-000-month": { title: "4 bedroom , DSQ Township,Runda,Kiambu road", description: null, generatedTitle: "House to Let in Kiambu Road, Nairobi \u2014 KES 300,000/month", generatedDescription: "4 bedroom all ensuite DSQ for staff TV room Private garden Back up generator Borehole water supply" },
  "house-to-let-mwembe-kisii-kes-2-500-month": { title: "Single rooms for rent", description: null, generatedTitle: "House to Let in Mwembe, Kisii \u2014 KES 2,500/month", generatedDescription: "Single rooms for rent" },
  "apartment-to-let-langata-rd-nairobi-kes-95-000-month": { title: "3bed Apt langata Rd", description: null, generatedTitle: "Apartment to Let in Langata Rd, Nairobi \u2014 KES 95,000/month", generatedDescription: "3 Bed (2 Ensuite) with SQ ,on 7th Flr. Ample parking, back up generator /water supply and solar panels. Open plan Kitchen, spacious wash area and balcony." },
  "house-to-let-lower-kabete-nairobi-kes-700-000-month": { title: "Elegant 5 bedroom Ambassadorial residence", description: null, generatedTitle: "House to Let in Lower Kabete, Nairobi \u2014 KES 700,000/month", generatedDescription: "5 bedroom Ambassadorial residence all ensuite situated within a secured gated community in the prestigious lower Kabete neighborhood Set on a private one acre compound DSQ" },
  "apartment-to-let-nyamataro-kisii-kes-4-500-month": { title: "Bedsitters for rent", description: null, generatedTitle: "Apartment to Let in Nyamataro, Kisii \u2014 KES 4,500/month", generatedDescription: "Bedsitters for rent" },
  "apartment-to-let-nyakoe-kisii-kes-8-000-month": { title: "Apartment for rent", description: null, generatedTitle: "Apartment to Let in Nyakoe, Kisii \u2014 KES 8,000/month", generatedDescription: "One and two bedroom,ample parking, security guaranteed" },
  "apartment-to-let-westlands-nairobi-kes-20-000-month": { title: "1-bedroom, Westlands", description: null, generatedTitle: "Apartment to Let in Westlands, Nairobi \u2014 KES 20,000/month", generatedDescription: "1 bedroom Spacious, own compound, ample parking space" },
  "apartment-to-let-westlands-nairobi-kes-15-000-month": { title: "Bedsitter, Westlands", description: null, generatedTitle: "Apartment to Let in Westlands, Nairobi \u2014 KES 15,000/month", generatedDescription: "Bedsitter Spacious" },
  "house-to-let-runda-nairobi-kes-300-000-month": { title: "Runda Evergreen,5 bedroom house to let", description: null, generatedTitle: "House to Let in Runda, Nairobi \u2014 KES 300,000/month", generatedDescription: "Expansive living and dining area Well manicured half acre garden DSQ for 2 Ample parking space Secure neighborhood" },
  "house-for-sale-karen-nairobi-kes-200-000-000-2": { title: "5 bedroom modern house for sale,Karen", description: null, generatedTitle: "House for Sale in Karen, Nairobi \u2014 KES 200,000,000", generatedDescription: "5 bedroom sitting in half an acre land Gated community with only 10 units Open dinning room Family room upstairs A private swimming pool" },
  "house-to-let-mombasa-diani-kes-10-000-month": { title: "3 bedroom Villa in Diani Beach", description: null, generatedTitle: "House to Let in Mombasa, Diani \u2014 KES 10,000/month", generatedDescription: "3 bedroom villa for staycation,10000 per night,has a pool wifi and 24/7 security 400 meters from the beach" },
  "apartment-to-let-ruiru-kiambu-kes-9-000-month": { title: "1-bedroom Ruiru", description: null, generatedTitle: "Apartment to Let in Ruiru, Kiambu \u2014 KES 9,000/month", generatedDescription: "I bedroom Secure compound Ample parking Availability of water 24/7 Inbuilt kitchen cabinets Installed instant shower Room well lit" },
  "apartment-to-let-ruiru-kiambu-kes-15-000-month": { title: "1-bedroom Ruiru", description: null, generatedTitle: "Apartment to Let in Ruiru, Kiambu \u2014 KES 15,000/month", generatedDescription: "I bedroom spacious Secure compound" },
  "apartment-to-let-ruiru-kiambu-kes-25-000-month": { title: "2-bedroom apartment", description: null, generatedTitle: "Apartment to Let in Ruiru, Kiambu \u2014 KES 25,000/month", generatedDescription: "2- bedroom Spacious Modern kitchen" },
  "house-for-sale-juja-kiambu-kes-13-500-000": { title: "3- bedroom Bungalow", description: null, generatedTitle: "House for Sale in Juja, Kiambu \u2014 KES 13,500,000", generatedDescription: "3-bedroom all en-suite Detached self-contained DSQ (ensuite) Modern open-plan kitchen with quality cabinetry Ample parking space" },
  "house-to-let-keroka-kisii-kes-15-000-month": { title: "Two bedroom for rent", description: null, generatedTitle: "House to Let in Keroka, Kisii \u2014 KES 15,000/month", generatedDescription: "Two bedroom house for rent,own compound, security, ample parking" },
  "apartment-to-let-kiogoro-kisii-kes-8-500-month-2": { title: "Two bedroom apartment for rent", description: null, generatedTitle: "Apartment to Let in Kiogoro, Kisii \u2014 KES 8,500/month", generatedDescription: "Two bedroom apartment,water is available, security guaranteed" },
  "house-to-let-westlands-nairobi-kes-400-000-month": { title: "House to let, Spring valley, Westlands", description: null, generatedTitle: "House to Let in Westlands, Nairobi \u2014 KES 400,000/month", generatedDescription: "Spacious living room and dining room Closed fully fitted kitchen Dedicated laundry place Private garden Ample parking lot" },
  "house-for-sale-runda-nairobi-kes-600-000-000": { title: "6 bedroom house,Runda", description: null, generatedTitle: "House for Sale in Runda, Nairobi \u2014 KES 600,000,000", generatedDescription: "6 bedrooms 5 sitting rooms House office Swimming pool Remote controlled gate Gym Ample parking Borehole Gazebo" },
  "house-for-sale-lavington-nairobi-kes-140-000-000": { title: "5 bedroom villa for sale, Lavington", description: null, generatedTitle: "House for Sale in Lavington, Nairobi \u2014 KES 140,000,000", generatedDescription: "Near lavington mall 5 spacious bedrooms all ensuite Elegant family and TV room Private beautiful garden Full backup generator" },
  "apartment-to-let-riverside-nairobi-kes-175-000-month": { title: "1 bedroom fully furnished, Riverside Square Apartment", description: null, generatedTitle: "Apartment to Let in Riverside, Nairobi \u2014 KES 175,000/month", generatedDescription: "Fully furnished 1 bedroom apartment High security Heated swimming pool Gym Entertainment area" },
  "house-for-sale-ongata-rongai-nairobi-kes-7-000-000": { title: "3 bedroom house for sale,Nkoroi,Ongata Rongai", description: null, generatedTitle: "House for Sale in Ongata Rongai, Nairobi \u2014 KES 7,000,000", generatedDescription: "Sitting in a 50 by 100 plot Spacious compound Well developed area Well planned payment plan with a deposit of 4 million" },
  "house-for-sale-ongata-rongai-nairobi-kes-14-000-000": { title: "4 bedroom all ensuite,ongata Rongai", description: null, generatedTitle: "House for Sale in Ongata Rongai, Nairobi \u2014 KES 14,000,000", generatedDescription: "4 bedroom all ensuite 5 modern bathrooms with pantries and laundry room Cabro paved driveways Ample nature and external lighting" },
  "house-for-sale-ruiru-nairobi-kes-26-000-000": { title: "5 bedroom masionette, Ruiru, Mugutha", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 26,000,000", generatedDescription: "5 bedroom all ensuite Family room Detached DSQ Own compound Sitting on a 50 by 100 plot Spacious and modern design" },
  "house-for-sale-thika-road-nairobi-kes-44-000-000": { title: "5 bedroom house,Kahawa Sukari", description: null, generatedTitle: "House for Sale in Thika Road, Nairobi \u2014 KES 44,000,000", generatedDescription: "5 spacious bedrooms 2 SQs Large compound with ample parking Secure and quiet for family set up" },
  "house-for-sale-kikuyu-nairobi-kes-23-000-000": { title: "5 bedroom all ensuite,Kamangu,Kikuyu", description: null, generatedTitle: "House for Sale in Kikuyu, Nairobi \u2014 KES 23,000,000", generatedDescription: "5 bedroom all ensuite with SQ Study room Backyard garden Swimming pool Fully equipped gym" },
  "apartment-to-let-utawala-nairobi-kes-15-000-month": { title: "1 bedroom for let,Utawala", description: null, generatedTitle: "Apartment to Let in Utawala, Nairobi \u2014 KES 15,000/month", generatedDescription: "Located in Utawala benedictor Few tenants in the compound (8) Walking distance from tarmac Dealing with landlord Well gated community" },
  "house-for-sale-ruiru-nairobi-kes-10-000-000": { title: "3 bedroom house for sale,Ruiru", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 10,000,000", generatedDescription: "3 bedroom all ensuite 4 km from Ruiru town 400M from the tarmac road Sitting on a 50 by 100 plot" },
  "house-for-sale-membley-nairobi-kes-27-000-000": { title: "4 bedroom for sale, Membley estate", description: null, generatedTitle: "House for Sale in Membley, Nairobi \u2014 KES 27,000,000", generatedDescription: "4 bedroom,2 ensuite Mature garden Fresh water reservor Gated community Servant quater" },
  "house-for-sale-kiambu-road-nairobi-kes-90-000-000": { title: "4 bedroom all ensuite, Thindigua,Kiambu road", description: null, generatedTitle: "House for Sale in Kiambu Road, Nairobi \u2014 KES 90,000,000", generatedDescription: "House in a 1/4 acre land Large sitting area with double volume Separate dining area Pantry and laundry area Home office Family room" },
  "house-for-sale-kiambu-road-nairobi-kes-90-000-000-2": { title: "4 bedroom all ensuite, Kiambu road", description: null, generatedTitle: "House for Sale in Kiambu Road, Nairobi \u2014 KES 90,000,000", generatedDescription: "4 bedroom all ensuite Gated community with 14 houses Cctv and manned security at the entrance Borehole Tv area" },
  "house-for-sale-kenyatta-road-off-thika-super-highway-nairobi-kes-30-000-000": { title: "A flat roof maisonette in Kenyatta road", description: null, generatedTitle: "House for Sale in Kenyatta Road,off Thika Super Highway, Nairobi \u2014 KES 30,000,000", generatedDescription: "A flat roof maisonette in Kenyatta road off Thika super highway 4 bedroom all ensuite 5 bathroom Modern finishes 25 minutes from cbd(Nairobi) Semi detached ensuite DSQ" },
  "house-for-sale-ruiru-nairobi-kes-15-000-000": { title: "Elegant 4 bedroom,all ensuite, Ruiru", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 15,000,000", generatedDescription: "Elegant 4 bedroom located at Mugutha estate ruiru All ensuite With ready title deed Well planned pay plan for you" },
  "house-for-sale-ruiru-nairobi-kes-27-000-000": { title: "4 bedroom masionette, Membley estate,Ruiru", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 27,000,000", generatedDescription: "All bedroom ensuite Fully fitted kitchen with water purifier Attic Self contained staff quarter Master bedroom with a walk in closet and jacuzzi" },
  "house-for-sale-elgon-view-eldoret-kes-30-000-000": { title: "Ultra modern 4 bedroom Maisonette, Eldoret", description: null, generatedTitle: "House for Sale in Elgon View, Eldoret \u2014 KES 30,000,000", generatedDescription: "4 spacious bedrooms Detached self contained SQ Exclusive gated estate with only 4 units Flexible payment plan" },
  "land-to-let-nyali-mombasa-kes-350-000-month": { title: "Nyali", description: null, generatedTitle: "Land to Let in Nyali, Mombasa \u2014 KES 350,000/month", generatedDescription: "I acre for lease Private Beach" },
  "apartment-to-let-ruiru-nairobi-kes-6-000-month": { title: "Kimbo bedsitter", description: null, generatedTitle: "Apartment to Let in Ruiru, Nairobi \u2014 KES 6,000/month", generatedDescription: "6000, well conditioned" },
  "apartment-to-let-kimbo-nairobi-kes-28-000-month": { title: "Kimbo 2 or 3 bedroom", description: null, generatedTitle: "Apartment to Let in Kimbo, Nairobi \u2014 KES 28,000/month", generatedDescription: "2 bedroom is 17000 3 bedroom is 28000" },
  "house-for-sale-thika-road-nairobi-kes-45-000-000": { title: "Mansion for sale,Kahawa Sukari", description: null, generatedTitle: "House for Sale in Thika Road, Nairobi \u2014 KES 45,000,000", generatedDescription: "Mansion for sale in Kahawa Sukari 4 bedroom all ensuite Dsq Ready title deed Sitting on a quarter of an acre Few meters from Thika road" },
  "house-for-sale-dunga-kisumu-kes-65-000-000": { title: "Beach house,3 bedroom,Dunga, Kisumu", description: null, generatedTitle: "House for Sale in Dunga, Kisumu \u2014 KES 65,000,000", generatedDescription: "Beach house sitting on half an acre 3 bedroom all ensuite Gently sloping and easy accessible Calm neighborhood Ready title deed" },
  "house-for-sale-kamiti-road-nairobi-kes-27-000-000": { title: "4 bedroom villa, Kamiti road,Tatu City", description: null, generatedTitle: "House for Sale in Kamiti Road, Nairobi \u2014 KES 27,000,000", generatedDescription: "4 spacious bedrooms Dsq Contemporary architecture with premium finishes Private parking and landscaped surrounding" },
  "house-for-sale-kahawa-sukari-nairobi-kes-44-000-000": { title: "5 bedroom house, Kahawa Sukari", description: null, generatedTitle: "House for Sale in Kahawa Sukari, Nairobi \u2014 KES 44,000,000", generatedDescription: "5 bedroom masionette for sale Ready title deed Sitting on a slightly larger than a quarter of acre plot. With a Dsq" },
  "house-for-sale-ruiru-nairobi-kes-23-000-000": { title: "5 bedroom house,Mugutha,Ruiru", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 23,000,000", generatedDescription: "5 bedroom house with an SQ,all ensuite for sale at Mugutha in a gated estate of 5 units Ready title deed" },
  "house-for-sale-ruiru-nairobi-kes-13-000-000": { title: "4 bedroom masionette in Ruiru", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 13,000,000", generatedDescription: "4 bedroom house with flat roof,modern kitchen,with perimeter wall with metallic gate Sitting at a 40*60 plot With ready title deed" },
  "house-for-sale-runda-nairobi-kes-400-000-000": { title: "Maisonette, Runda", description: null, generatedTitle: "House for Sale in Runda, Nairobi \u2014 KES 400,000,000", generatedDescription: "Fully furnished with high end finished and stylish decor Sitting on a 1/2 acre plot in a secure and serene environment Currently generating a rental income of Kshs.1.3m per month Ideal for diplomatic residence, executive rental or private family living" },
  "house-for-sale-kabete-nairobi-kes-250-000-000": { title: "5-bedroom Nyari, Kiambu", description: null, generatedTitle: "House for Sale in Kabete, Nairobi \u2014 KES 250,000,000", generatedDescription: "5-bedroom Sitting on a 1/2 acre Gated community Featuring all en-suite bedroom Elegant bathroom Private entertainment area with can be used as gym or office" },
  "house-for-sale-lavington-nairobi-kes-140-000-000-2": { title: "5-bedroom, Lavington", description: null, generatedTitle: "House for Sale in Lavington, Nairobi \u2014 KES 140,000,000", generatedDescription: "Exclusive 3-story design Open plan layout with floor to ceiling glass doors Landscaped garden and panoramic views Spacious open plan kitchen with a separate chef's kitchen Ample parking space 24/7 high end security with CCCTV Fully integrated home automation for lighting, doors and curtains" },
  "house-to-let-lavington-nairobi-kes-380-000-month": { title: "5 bedroom, Lavington", description: null, generatedTitle: "House to Let in Lavington, Nairobi \u2014 KES 380,000/month", generatedDescription: "5 bedroom Palatial living space Gourmet kitchen Luxurious bedroom" },
  "house-to-let-runda-nairobi-kes-350-000-month": { title: "4 bedroom luxurious Villa for rent,Runda", description: null, generatedTitle: "House to Let in Runda, Nairobi \u2014 KES 350,000/month", generatedDescription: "5 bedroom villa for rent in Runda Spacious interior with premium finishes Natural light 350,000/= per month" },
  "house-for-sale-ruiru-nairobi-kes-50-000-000": { title: "5 bedroom for sale, Membley estate,ruiru", description: null, generatedTitle: "House for Sale in Ruiru, Nairobi \u2014 KES 50,000,000", generatedDescription: "5 bedroom for sale, Membley estate, ruiru Approximately 800 meters off tarmac road Gated community with ready title deed Sitting in a 100 by 100 fits Ready title deed" },
  "apartment-to-let-westlands-nairobi-kes-120-000-month": { title: "Riverside, Westlands", description: null, generatedTitle: "Apartment to Let in Westlands, Nairobi \u2014 KES 120,000/month", generatedDescription: "High end 2 bedroom apartments in new building" },
  "apartment-to-let-westlands-nairobi-kes-12-000-month": { title: "Orchid Residency, Westlands", description: null, generatedTitle: "Apartment to Let in Westlands, Nairobi \u2014 KES 12,000/month", generatedDescription: "2 bedroom furnished apartments, 12000 per night" },
  "apartment-to-let-kasarani-nairobi-kes-25-000-month": { title: "1 bedroom", description: null, generatedTitle: "Apartment to Let in Kasarani, Nairobi \u2014 KES 25,000/month", generatedDescription: "Very spacious 1 bedroom, easy to access and it's new" },
  "apartment-to-let-kasarani-nairobi-kes-20-000-month": { title: "Apartment", description: null, generatedTitle: "Apartment to Let in Kasarani, Nairobi \u2014 KES 20,000/month", generatedDescription: "I bedroom. Very spacious. Along the mainroad" },
  "apartment-to-let-allsops-nairobi-kes-20-000-month": { title: "1 Bedroom", description: null, generatedTitle: "Apartment to Let in Allsops, Nairobi \u2014 KES 20,000/month", generatedDescription: "easy to access along the outering road highway" },
  "commercial-to-let-roysambu-nairobi-kes-30-000-month": { title: "Office space", description: null, generatedTitle: "Commercial to Let in Roysambu, Nairobi \u2014 KES 30,000/month", generatedDescription: "They are easy to access and very affordable for office space" },
  "house-for-sale-runda-nairobi-kes-350-000-000": { title: "5 bedroom +2 bedroom dsq ,Runda", description: null, generatedTitle: "House for Sale in Runda, Nairobi \u2014 KES 350,000,000", generatedDescription: "5 bedroom all ensuite home in Runda Evergreen with pool rooftop office and 2 bedroom DSQ. Sitting on half acre." },
  "apartment-for-sale-ruiru-kiambu-county-kes-24-000-000": { title: "4 bedroom,all ensuite,Ruiru", description: null, generatedTitle: "Apartment for Sale in Ruiru, Kiambu County \u2014 KES 24,000,000", generatedDescription: "4 bedroom all ensuite, fully fitted kitchen with pantries, family room,dsq, ample parking for 4 cars,access to the roof Terence." },
  "house-for-sale-kamiti-road-nairobi-kes-29-000-000": { title: "4 bedroom, All ensuite, Kamiti road", description: null, generatedTitle: "House for Sale in Kamiti Road, Nairobi \u2014 KES 29,000,000", generatedDescription: "Gated community ,4 bedroom all ensuite,own compound plus 2 Dsqs Has study room and office Sitting in a 50*100 plot" },
  "house-for-sale-ruiru-kiambu-county-kes-81-000-000": { title: "4 bedroom Maisonette,Kijani Ridge,Tatu city", description: null, generatedTitle: "House for Sale in Ruiru, Kiambu County \u2014 KES 81,000,000", generatedDescription: "4 bedroom with staff quarters,family, laundry room,gym room,sauna and steam bathroom Fitted with solar power panels and kplc back up. Solar water heater Automated sliding gate On a 100*100 fits piece of land." },
  "house-for-sale-ruiru-kiambu-county-kes-9-000-000": { title: "3 bedroom,all ensuite,Ruiru,Kimbo", description: null, generatedTitle: "House for Sale in Ruiru, Kiambu County \u2014 KES 9,000,000", generatedDescription: "3 bedroom,all ensuite with flatroof.its 2.5 kms from Thika super highway It has modern and elegant finishes Spacious sunken living room fitted with modern gypsum and strip lights It's sitter on a plot size bigger than 40*60 with ready title deed." },
  "apartment-for-sale-kamiti-road-nairobi-kes-32-000-000": { title: "4 bedroom,all ensuite,Kamiti road", description: null, generatedTitle: "Apartment for Sale in Kamiti Road, Nairobi \u2014 KES 32,000,000", generatedDescription: "4 bedroom all ensuite plus 2 Dsqs and office on own compound in a controlled estate.Sitted on a plot size bigger than 50 by 100." },
  "house-to-let-off-namanga-rd-kitengela-kes-35-000-month": { title: "3 Bed Bungalow @ Muigai Estate, Kitengela", description: null, generatedTitle: "House to Let in Off Namanga Rd, Kitengela \u2014 KES 35,000/month", generatedDescription: "A well finished 3 Bed Bungalow, master ensuite." },
  "house-to-let-off-namanga-rd-kitengela-kes-44-000-month": { title: "3 Bed Hse in Muigai Estate, Kitengela", description: null, generatedTitle: "House to Let in Off Namanga Rd, Kitengela \u2014 KES 44,000/month", generatedDescription: "A neat 3 Bed bungalow in a Gated community" },
  "commercial-to-let-cbd-nairobi-kes-65-000-month": { title: "Hazina towers", description: null, generatedTitle: "Commercial to Let in CBD, Nairobi \u2014 KES 65,000/month", generatedDescription: "It's in a good location, it's clean and it's environment too" },
  "house-for-sale-kiserian-nairobi-kes-6-000-000": { title: "3 bedroom bungalow,Kiserian,Nairobi", description: null, generatedTitle: "House for Sale in Kiserian, Nairobi \u2014 KES 6,000,000", generatedDescription: "3 bedroom bungalow,ensuite in Kiserian,water electricity and WiFi available" },
  "house-for-sale-kiserian-nairobi-kes-10-000-000": { title: "4 bedroom bungalow, Kiserian, Nairobi", description: null, generatedTitle: "House for Sale in Kiserian, Nairobi \u2014 KES 10,000,000", generatedDescription: "4 bedroom bungalow in Kiserian,200 meters from kiserian town, water electricity and WiFi available" },
  "apartment-to-let-embakasi-nairobi-kes-22-000-month": { title: "2 bedroom house,Umoja II, Embakasi West", description: null, generatedTitle: "Apartment to Let in Embakasi, Nairobi \u2014 KES 22,000/month", generatedDescription: "2 bedroom house to let,in Umoja 2 kwa chief,Unity Court opposite Manmin church" },
  "apartment-to-let-embakasi-nairobi-kes-17-000-month": { title: "1 bedroom,Umoja II, Embakasi West", description: null, generatedTitle: "Apartment to Let in Embakasi, Nairobi \u2014 KES 17,000/month", generatedDescription: "1 bedroom house available at Umoja 2 (kwa chief) opposite manmin church" },
  "house-for-sale-kiserian-nairobi-kes-3-500-000": { title: "3 bedroom house, Kiserian", description: null, generatedTitle: "House for Sale in Kiserian, Nairobi \u2014 KES 3,500,000", generatedDescription: "3 bedroom house,has electricity,water, WiFi, gazebo and outside toilet" },
  "apartment-for-sale-kiserian-nairobi-kes-17-000-000": { title: "Six bedroom house, Orelai Kiserian", description: null, generatedTitle: "Apartment for Sale in Kiserian, Nairobi \u2014 KES 17,000,000", generatedDescription: "It's a six bedroom house,with electricity,wifi and water available.2.5 km from tarmac road" },
  "house-for-sale-kiserian-nairobi-kes-7-500-000": { title: "Four bedroom bungalow, Kiserian", description: null, generatedTitle: "House for Sale in Kiserian, Nairobi \u2014 KES 7,500,000", generatedDescription: "Four bedroom bungalow sitting on a quarter,water, electricity and WiFi" },
  "apartment-to-let-kathemboni-machakos-kes-12-000-month": { title: "2 Bed Apt in Machakos Town, Kathemboni", description: null, generatedTitle: "Apartment to Let in Kathemboni, Machakos \u2014 KES 12,000/month", generatedDescription: "2 Bed Apt on ground floor." },
  "house-to-let-300m-off-namanga-rd-kitengela-kes-40-000-month": { title: "3Bed maisonette at Muigai Estate, Kitengela", description: null, generatedTitle: "House to Let in 300m Off Namanga Rd, Kitengela \u2014 KES 40,000/month", generatedDescription: "3 bed maisonette in Kitengela Town, Muigai Estate , 300m from Namanga Rd" },
  "house-for-sale-ngong-road-nairobi-kes-20-000-000": { title: "3Bed Maisonette @ Woodley", description: null, generatedTitle: "House for Sale in Ngong Road, Nairobi \u2014 KES 20,000,000", generatedDescription: "3Bed maisonette with a dsq in a gated community of 40 units and near Adams Arcade. All amenities avaliable" },
  "house-to-let-off-namanga-rd-kitengela-kes-50-000-month": { title: "5 Bed Maisonette at Muigai Estate, Kitengela", description: null, generatedTitle: "House to Let in Off Namanga Rd, Kitengela \u2014 KES 50,000/month", generatedDescription: "5 bed Maisonette at Muigai Estate, Kitengela, 300m from Namanga Rd" },
  "land-for-sale-karen-nairobi-kes-80-000-000": { title: "Land at Karen hardy", description: null, generatedTitle: "Land for Sale in Karen, Nairobi \u2014 KES 80,000,000", generatedDescription: "The land is located at Karen hardy and is 1 acre on red soil near giraffe centre." },
  "apartment-for-sale-isinya-isinya-kiserian-road-kes-3-000-000": { title: "Land", description: null, generatedTitle: "Apartment for Sale in Isinya, Isinya Kiserian Road \u2014 KES 3,000,000", generatedDescription: "7 acrs land on sale at Isinya kiserian road 3km from Isinya town and 2km off Isinya kiserian road . land is subdivided into 1 acre each at 3m per acre" },
  "apartment-for-sale-nonkoprir-sameri-kitengela-nonkopir-kes-1-700-000": { title: "commercial plots", description: null, generatedTitle: "Apartment for Sale in Nonkoprir Sameri, Kitengela Nonkopir \u2014 KES 1,700,000", generatedDescription: "Variety plot on sale at naomkopir sameri 3km from kitengela KCB BANK@ 1.7m per plot" },
  "house-for-sale-seniorstaff-athiriver-kes-45-000-000": { title: "7 Bed maisonette in Athi River", description: null, generatedTitle: "House for Sale in Seniorstaff, Athiriver \u2014 KES 45,000,000", generatedDescription: "7bedroom maisonette for sale on 1/2 acre at Athi River senior staff 500metres to mlolongo express way and 10minute drive to kitengela town@ 45m" },
  "house-for-sale-kolonpoi-kitengela-kes-5-500-000": { title: "3 bed residential house, Kitengela", description: null, generatedTitle: "House for Sale in Kolonpoi, Kitengela \u2014 KES 5,500,000", generatedDescription: "3 bedroom house on sale at kolopoi, 4km from kitengela town and 1km from kitengela Namanga highway. on size 50*100 plot" },
  "land-for-sale-malili-machakos-kes-2-400-000": { title: "4 acres at Malili", description: null, generatedTitle: "Land for Sale in Malili, Machakos \u2014 KES 2,400,000", generatedDescription: "Malili, 4 acres near Kilima Kiu hotel. Fertile land with a stream. Scenic area. 2.4 million per acre. With title deed." },
  "apartment-for-sale-isinya-kiserian-road-isinya-kes-3-000-000": { title: "land", description: null, generatedTitle: "Apartment for Sale in Isinya Kiserian Road, Isinya \u2014 KES 3,000,000", generatedDescription: "7 acres land on sale at isinya kiserian road 3km from isinya town and 2km off isinya kiserian road in a developed area @3m per acre slightly negotiable" },
  "apartment-to-let-kasarani-nairobi-kes-20-000-month-2": { title: "Seasons Residence", description: null, generatedTitle: "Apartment to Let in Kasarani, Nairobi \u2014 KES 20,000/month", generatedDescription: "2 bedroom apartments for rent" },
  "land-for-sale-muigai-estate-kitengela-kes-4-500-000": { title: "100 x 100 Plot", description: null, generatedTitle: "Land for Sale in Muigai Estate, Kitengela \u2014 KES 4,500,000", generatedDescription: "A plot in a well built and good neighbourhood in Muigai Estate , 200 m off Namanga Rd" },
  "house-for-sale-off-namanga-rd-kitengela-kes-11-000-000": { title: "3 bed bungalow in Muigai Estate", description: null, generatedTitle: "House for Sale in Off Namanga Rd, Kitengela \u2014 KES 11,000,000", generatedDescription: "3 Bed all ensuite, 300 m off Namanga Rd" },
  "apartment-to-let-southb-nairobi-kes-45-month": { title: "3 Bedroom apt in South B.", description: null, generatedTitle: "Apartment to Let in SouthB, Nairobi \u2014 KES 45/month", generatedDescription: "Apartment to Let in SouthB, Nairobi \u2014 KES 45/month. Contact the lister for details, price, and availability." },
  "land-for-sale-tala-kyanzavi-kes-7-500-000": { title: "4.5 acres at Donyo Sabuk", description: null, generatedTitle: "Land for Sale in Tala, Kyanzavi \u2014 KES 7,500,000", generatedDescription: "4.5 acres with title prime land suitable for commercial and agricultural purposes." },
  "land-for-sale-mpeketoni-lamu-kes-1-000-000": { title: "land in Lamu", description: null, generatedTitle: "Land for Sale in Mpeketoni, Lamu \u2014 KES 1,000,000", generatedDescription: "10 acres arable land near the proposed Lamu Airport. shs 1M per acre" },
  "house-short-term-rental-hurlighurm-nairobi-kes-9-500-night": { title: "2 bedroom apartment,Hurlighurm", description: null, generatedTitle: "House Short-Term Rental in Hurlighurm \xB7, Nairobi \u2014 KES 9,500/night", generatedDescription: "Located along argwings Kodhek road Walking distance to social amenities Has gym Spacious balcony Backup generator Fully fitted kitchen" },
  "house-short-term-rental-nyankongo-kisii-kes-7-500-night": { title: "Airbnb available in nyankongo Kisii", description: null, generatedTitle: "House Short-Term Rental in Nyankongo \xB7, Kisii \u2014 KES 7,500/night", generatedDescription: "Air bnb available at Nyankongo Kisii a few km from kisii town,there is car parking,water, electricity,fridge, microwave and wifi available" },
  "house-short-term-rental-mwembe-kisii-kes-6-000-night": { title: "Airbnb available at mwembe kisii", description: null, generatedTitle: "House Short-Term Rental in Mwembe \xB7, Kisii \u2014 KES 6,000/night", generatedDescription: "Air bnb available at mwembe kisii, fancy beds, kitchen staffs available,water, electricity , security,wifi available also car parking available" },
  "house-short-term-rental-nyatieko-kisii-kes-2-500-night": { title: "Airbnb available at nyatieko kisii", description: null, generatedTitle: "House Short-Term Rental in Nyatieko \xB7, Kisii \u2014 KES 2,500/night", generatedDescription: "Air bnb available at nyatieko kisii, ample parking,water and electricity available, kitchen staffs available,wifi available too" },
  "house-short-term-rental-suneka-kisii-kes-3-000-night": { title: "Air bnbs available at suneka kisii", description: null, generatedTitle: "House Short-Term Rental in Suneka \xB7, Kisii \u2014 KES 3,000/night", generatedDescription: "Air bnb available at suneka kisii,water, l available,security guaranteed,kitchen staffs available,fridge,fancy and clean bed,Wifi available" },
  "house-short-term-rental-nyanchwa-kisii-kes-2-500-night": { title: "Airbnb available in kisii nyanchwa", description: null, generatedTitle: "House Short-Term Rental in Nyanchwa \xB7, Kisii \u2014 KES 2,500/night", generatedDescription: "Air bnb in kisii nyanchwa" },
  "house-short-term-rental-keroka-kisii-kes-2-000-night": { title: "Airbnb available in kisii", description: null, generatedTitle: "House Short-Term Rental in Keroka \xB7, Kisii \u2014 KES 2,000/night", generatedDescription: "Air bnb available at kisii,keroka,ample parking, water, electricity, kitchen staffs available" },
  "house-short-term-rental-keroka-kisii-kes-2-000-night-2": { title: "Airbnb available in kisii", description: null, generatedTitle: "House Short-Term Rental in Keroka \xB7, Kisii \u2014 KES 2,000/night", generatedDescription: "Air bnb available at kisii,keroka,ample parking, water, electricity, kitchen staffs available" },
  "house-short-term-rental-kilimani-nairobi-kes-10-500-night": { title: "2 bedroom, Kilimani", description: null, generatedTitle: "House Short-Term Rental in Kilimani \xB7, Nairobi \u2014 KES 10,500/night", generatedDescription: "Cosy and elegant 2 bedroom in kilimani Spacious and modern interior High speed wifi Smart tv with Netflix" },
  "house-short-term-rental-kileleshwa-nairobi-kes-11-000-night": { title: "2 bedroom in Kileleshwa", description: null, generatedTitle: "House Short-Term Rental in Kileleshwa \xB7, Nairobi \u2014 KES 11,000/night", generatedDescription: "Spacious 2 bedroom With heated pool Fully equipped gym Children play area Ample parking" },
  "house-short-term-rental-kilimani-nairobi-kes-6-500-night": { title: "Airbnb in golden park apartments, kilimani", description: null, generatedTitle: "House Short-Term Rental in Kilimani \xB7, Nairobi \u2014 KES 6,500/night", generatedDescription: "Self check in instructions Rooftop gulf course Residential shops and restaurants Gym Has a backup generator" },
  "house-short-term-rental-kilimani-nairobi-kes-6-500-night-2": { title: "Classy 1 bedroom, kilimani,yaya center", description: null, generatedTitle: "House Short-Term Rental in Kilimani \xB7, Nairobi \u2014 KES 6,500/night", generatedDescription: "Fully furnished with lift and wifi Has Washing machine Kids playground Fully equipped kitchen 2 minutes from yaya center" },
  "house-short-term-rental-nyatieko-kisii-kes-2-000-night": { title: "Air bnbs at nyatieko kisii", description: null, generatedTitle: "House Short-Term Rental in Nyatieko \xB7, Kisii \u2014 KES 2,000/night", generatedDescription: "Air bnbs available at nyatieko kisii,water,wifi and security available" },
  "house-short-term-rental-suneka-kisii-kes-3-000-night-2": { title: "Air bnbs available at suneka kisii", description: null, generatedTitle: "House Short-Term Rental in Suneka \xB7, Kisii \u2014 KES 3,000/night", generatedDescription: "Air bnbs available at suneka kisii, security,water, kitchen staffs and WiFi available" },
  "house-short-term-rental-keroka-kisii-kes-2-000-night-3": { title: "Air bnbs available at keroka kisii", description: null, generatedTitle: "House Short-Term Rental in Keroka \xB7, Kisii \u2014 KES 2,000/night", generatedDescription: "Air bnbs available at keroka near keroka TTC" },
  "house-short-term-rental-egesa-kisii-kes-2-500-night": { title: "Air bnbs available at egesa kisii", description: null, generatedTitle: "House Short-Term Rental in Egesa \xB7, Kisii \u2014 KES 2,500/night", generatedDescription: "Air bnbs available,parking, conducive environment, security is guaranteed,water and WiFi available" },
  "house-short-term-rental-minyinkwa-kisii-kes-2-000-night": { title: "Air bnbs available at minyinkwa kisii", description: null, generatedTitle: "House Short-Term Rental in Minyinkwa \xB7, Kisii \u2014 KES 2,000/night", generatedDescription: "Air bnbs available at minyinkwa kisii,clean environment, security,water is available" },
  "house-short-term-rental-milimani-kisii-kes-3-000-night": { title: "Air bnbs available at milimani kisii", description: null, generatedTitle: "House Short-Term Rental in Milimani \xB7, Kisii \u2014 KES 3,000/night", generatedDescription: "Air bnbs available at milimani kisii, parking,security,water,privacy,wifi and kitchen staffs all available" },
  "house-short-term-rental-nyamataro-kisii-kes-2-000-night": { title: "Air bnbs available at nyamataro kisii", description: null, generatedTitle: "House Short-Term Rental in Nyamataro \xB7, Kisii \u2014 KES 2,000/night", generatedDescription: "Air bnbs available at nyamataro near nyabururu girls, security available,water, electricity and wifi" },
  "house-short-term-rental-nyanchwa-kisii-kes-2-500-night-2": { title: "Air bnbs at Nyanchwa kisii", description: null, generatedTitle: "House Short-Term Rental in Nyanchwa \xB7, Kisii \u2014 KES 2,500/night", generatedDescription: "Air bnbs available at Nyanchwa kisii, ample parking, security available, privacy,water and wifi available" },
  "house-short-term-rental-kilimani-nairobi-kes-7-500-night": { title: "Comfy Airbnb in Kilimani", description: null, generatedTitle: "House Short-Term Rental in Kilimani \xB7, Nairobi \u2014 KES 7,500/night", generatedDescription: "Fully furnished 13th floor Pool Gym Balcony" },
  "house-short-term-rental-nyeri-town-nyeri-kes-2-500-night": { title: "Elegant 1 bedroom Airbnb", description: null, generatedTitle: "House Short-Term Rental in Nyeri Town \xB7, Nyeri \u2014 KES 2,500/night", generatedDescription: "Elegant 1 bedroom Security Ample parking Free WiFi Privacy" },
  "house-short-term-rental-kericho-town-kericho-kes-2-500-night": { title: "Elegant one bedroom in Kericho", description: null, generatedTitle: "House Short-Term Rental in Kericho Town \xB7, Kericho \u2014 KES 2,500/night", generatedDescription: "Elegant 1 bedroom with modern interior Reliable Wifi Secure parking Peaceful environment" },
  "house-short-term-rental-kiriaini-othaya-kes-5-000-night": { title: "Othaya Farm House", description: null, generatedTitle: "House Short-Term Rental in Kiriaini \xB7, Othaya \u2014 KES 5,000/night", generatedDescription: "Self contained cottage located on a 5 acre tea farm" },
  "apartment-short-term-rental-south-b-nairobi-kes-3-500-night": { title: "Altra Modern studio,Balozi suites, South B", description: null, generatedTitle: "Apartment Short-Term Rental in South B \xB7, Nairobi \u2014 KES 3,500/night", generatedDescription: "Stylish and fully furnished studio Clean secure and serene environment Perfect for staycation, business trip and short stay Prime location,easy to access JKia or cbd" },
  "house-short-term-rental-utawala-nairobi-kes-2-500-night": { title: "1 bedroom Airbnb in Utawala", description: null, generatedTitle: "House Short-Term Rental in Utawala \xB7, Nairobi \u2014 KES 2,500/night", generatedDescription: "Elevator Fully furnished 10 minutes drive from JKia Netflix and Wifi Queen bed size" },
  "house-short-term-rental-diani-mombasa-kes-48-000-night": { title: "Shan homes", description: null, generatedTitle: "House Short-Term Rental in Diani \xB7, Mombasa \u2014 KES 48,000/night", generatedDescription: "Comfy Airbnb Modern fully furnished apartments Spacious" },
  "house-short-term-rental-nyali-mombasa-kes-3-500-night": { title: "1 bedroom Airbnb,Nyali road", description: null, generatedTitle: "House Short-Term Rental in Nyali \xB7, Mombasa \u2014 KES 3,500/night", generatedDescription: "Modern furnitured 1 bedroom Airbnb in Nyali With parking privacy and security" },
  "house-short-term-rental-eldoret-town-eldoret": { title: "Stylish Airbnb, Eldoret town", description: null, generatedTitle: "House Short-Term Rental in Eldoret Town \xB7, Eldoret", generatedDescription: "Clean, stylish and fully furnished Airbnb available in eldoret town Security and privacy guaranteed" },
  "house-short-term-rental-diani-mombasa-kes-23-000-night": { title: "Comfy Airbnb", description: null, generatedTitle: "House Short-Term Rental in Diani \xB7, Mombasa \u2014 KES 23,000/night", generatedDescription: "Modern fully furnished 2 bedroom Spacious Swimming pool" },
  "house-short-term-rental-watamu-mombasa-kes-15-000-night": { title: "Comfy 1 bedroom Airbnb", description: null, generatedTitle: "House Short-Term Rental in Watamu \xB7, Mombasa \u2014 KES 15,000/night", generatedDescription: "Swimming pool Modern fully furnished Spacious A lot of privacy" },
  "apartment-short-term-rental-membley-nairobi-kes-2-500-night": { title: "Stylish Studio,OJ, Membley", description: null, generatedTitle: "Apartment Short-Term Rental in Membley \xB7, Nairobi \u2014 KES 2,500/night", generatedDescription: "Stylish Studio Airbnb with parking,wifi Netflix and privacy" },
  "house-short-term-rental-roysambu-nairobi-kes-3-000-night": { title: "Cozy 1 bedroom, Roysambu, Thika road", description: null, generatedTitle: "House Short-Term Rental in Roysambu \xB7, Nairobi \u2014 KES 3,000/night", generatedDescription: "Modern furniture apartment with parking WiFi and Netflix" },
  "house-short-term-rental-kileleshwa-nairobi-kes-5-000-night": { title: "Cozy 1 bedroom Airbnb", description: null, generatedTitle: "House Short-Term Rental in Kileleshwa \xB7, Nairobi \u2014 KES 5,000/night", generatedDescription: "Modern fully furnished apartments" },
  "house-short-term-rental-syokimau-nairobi-kes-3-500-night": { title: "Cozy studios", description: null, generatedTitle: "House Short-Term Rental in Syokimau \xB7, Nairobi \u2014 KES 3,500/night", generatedDescription: "Modern furnished,free WiFi, equipped kitchen, easy to access JKIA and SGR" },
  "house-short-term-rental-kilimani-nairobi-kes-7-000-night": { title: "Luxurious 1 bedroom Airbnb in Kilimani, Nairobi", description: null, generatedTitle: "House Short-Term Rental in Kilimani \xB7, Nairobi \u2014 KES 7,000/night", generatedDescription: "Luxurious Airbnb in Kilimani Nairobi, with a swimming pool,wifi, parking and top notch security" },
  "house-short-term-rental-embakasi-nairobi-kes-3-000-night": { title: "BT Homestay Airbnb", description: null, generatedTitle: "House Short-Term Rental in Embakasi \xB7, Nairobi \u2014 KES 3,000/night", generatedDescription: "Modern furnished apartments with WiFi and parking. Cozy 1 bedroom and studios" },
  "apartment-short-term-rental-opposite-trm-nairobi-kes-2-800-night": { title: "Cosy studio,Roysambu,Thika road", description: null, generatedTitle: "Apartment Short-Term Rental in Opposite TRM \xB7, Nairobi \u2014 KES 2,800/night", generatedDescription: "Cosy studio opposite TRM,with parking, WiFi and Netflix" },
  "apartment-short-term-rental-lumumba-drive-trm-nairobi-kes-3-200-night": { title: "Cosy studio in Lumumba Drive, TRM", description: null, generatedTitle: "Apartment Short-Term Rental in Lumumba drive,TRM \xB7, Nairobi \u2014 KES 3,200/night", generatedDescription: "Cosy studio at Lumumba drive, Roysambu.with WiFi , Netflix and Parking" },
  "house-short-term-rental-kilimani-nairobi-kes-10-000-night": { title: "Cozy 3 bedroom", description: null, generatedTitle: "House Short-Term Rental in Kilimani \xB7, Nairobi \u2014 KES 10,000/night", generatedDescription: "Cozy 3 bedroom with screen in 2 bedroom which are ensuite" },
  "apartment-short-term-rental-south-b-nairobi-kes-2-500-night": { title: "Cozy studio south B", description: null, generatedTitle: "Apartment Short-Term Rental in South B \xB7, Nairobi \u2014 KES 2,500/night", generatedDescription: "Modern cozy studio with Wifi, studio table, cozy seat" },
  "land-for-sale-masinga-kes-250-000": { title: "50*100 Plots For Sale at Miangeni kithyoko- masinga subcounty", description: null, generatedTitle: "Land for Sale in Masinga \u2014 KES 250,000", generatedDescription: "-Ready Title Deeds -Water Supply -Electricity Available -Ready for Development -Site visit" },
  "land-for-sale-ngarua-kes-1-600-000": { title: "Acre for sale,Ng'arua, Nyahururu", description: null, generatedTitle: "Land for Sale in Ng'arua \u2014 KES 1,600,000", generatedDescription: "Acre land for sale in Ng'arua. Situated just 3km from nyahururu Ng'arua highway Ready title deed ready for transfer Ideal for farming" },
  "land-for-sale-kieni-solio-kes-1-600-000": { title: "Acre plot for sale,Kieni Solio", description: null, generatedTitle: "Land for Sale in Kieni Solio \u2014 KES 1,600,000", generatedDescription: "Land for sale in kieni Solio,just 3 km from Nyeri nyahururu road Ready title deed The property is well drained and offers a clear view of the rhino watch safari lodge" },
  "land-for-sale-nyeri-tetu-kes-8-000-000": { title: "Land for sale,Tetu,Nyeri", description: null, generatedTitle: "Land for Sale in Nyeri Tetu \u2014 KES 8,000,000", generatedDescription: "2.2 acre land for sale in Tetu Nyeri with high production on tea leaves. A possible of 10k kgs annually Touching a stream Has 1/4 acre for farming and another 1/4 acre has mature hass avocados Has a pit latrine as well" },
  "land-for-sale-mukurweini-kes-3-200-000": { title: "Prime 1 acre for sale,Mukurweini", description: null, generatedTitle: "Land for Sale in Mukurweini \u2014 KES 3,200,000", generatedDescription: "High fertile land perfect for farming Excellent road accessibility Peaceful and secure neighborhood Ideal for residential and commercial use" },
  "land-for-sale-along-gatitu-maruguru-road-kes-2-000-000": { title: "Prime Residential 50 by 100 plot for sale,Gatitu,Nyeri", description: null, generatedTitle: "Land for Sale in Along Gatitu-Maruguru Road \u2014 KES 2,000,000", generatedDescription: "50 by 100 plots Ideal for residential development Serene and secure neighborhood Excellent access roads Flexible payment plan" },
  "land-for-sale-utawala-kes-15-000-000": { title: "100*100 plots for sale, Utawala", description: null, generatedTitle: "Land for Sale in Utawala \u2014 KES 15,000,000", generatedDescription: "Ready Title Deed Both are corner plots touching the tarmac At Utawala, Kinca" },
  "land-for-sale-kiawara-kes-300-000": { title: "1/8 Acre Kiawara Plot for sale", description: null, generatedTitle: "Land for Sale in Kiawara \u2014 KES 300,000", generatedDescription: "Located within Kiawara town 100 m from ngobit tarmac Next to kieni west DCC office Water and electricity available Suitable for residential homes" },
  "land-for-sale-nanyuki-kes-800-000": { title: "1/8 Acre plot for sale,Nanyuki", description: null, generatedTitle: "Land for Sale in Nanyuki \u2014 KES 800,000", generatedDescription: "10 minutes drive from Nanyuki town On site amenities Water and electricity on site Ideal for residential development" },
  "land-for-sale-diani-kes-2-500-000": { title: "50*100 plots for sale,Diani", description: null, generatedTitle: "Land for Sale in Diani \u2014 KES 2,500,000", generatedDescription: "It's strategically located just a few minutes from Diani beach Ready title deed Prime location Flexible payment plan Ideal for residential and holiday home" },
  "land-for-sale-kitengela-kes-1-600-000": { title: "50*100 Prime Plots For sale, Kitengela", description: null, generatedTitle: "Land for Sale in Kitengela \u2014 KES 1,600,000", generatedDescription: "Ready title deed 7 minutes drive from kitengela town Gated community Ready to build Serene neighborhood 15 minutes drive from JKia" },
  "land-for-sale-malindi-kes-250-000": { title: "Kakoneni Acres for sale, Malindi", description: null, generatedTitle: "Land for Sale in Malindi \u2014 KES 250,000", generatedDescription: "The land is easily accessible Freehold title deed Easy access road High value appreciation Serene and developing environment" },
  "land-for-sale-malindi-kes-450-000": { title: "50*100 Beach Plot,Ocean view, Malindi", description: null, generatedTitle: "Land for Sale in Malindi \u2014 KES 450,000", generatedDescription: "50*100 beach plot with an ocean view available in malindi for 450k cash price Well planned monthly installments of 6 months with a deposit of 100k Site visit every day" },
  "land-for-sale-dakacha-malindi-kes-310-000": { title: "Land for sale in Dakacha,Malindi", description: null, generatedTitle: "Land for Sale in Dakacha Malindi \u2014 KES 310,000", generatedDescription: "Selling in acres with ready title deed 310k cash price 12 months payment plan 40 minutes drive from Malindi town" },
  "land-for-sale-matuu-kes-275-000": { title: "1/8 acre for sale,Kivandini,Matuu", description: null, generatedTitle: "Land for Sale in Matuu \u2014 KES 275,000", generatedDescription: "1/8 acre available for sale at Kivandini Matuu, Machakos county With ready title deed Water and electricity on site Site visit every end month" },
  "land-for-sale-kanthuni-kes-200-000": { title: "1 acre for sale,Kanthuni,Makueni", description: null, generatedTitle: "Land for Sale in Kanthuni \u2014 KES 200,000", generatedDescription: "Land available in acres,in Kanthuni Makueni county Virgin land Water and electricity is easier accessible" },
  "land-for-sale-makindu-makueni-kes-700-000": { title: "1 acre for sale,Makindu, Makueni", description: null, generatedTitle: "Land for Sale in Makindu,Makueni \u2014 KES 700,000", generatedDescription: "The land is near st Peter's Catholic church Part of the land cleared the rest is virgin land Title deed available Suitable for farming" },
  "land-for-sale-muranga-kes-650-000": { title: "Muranga/Mirira area,1/8 Acre for sale", description: null, generatedTitle: "Land for Sale in Muranga \u2014 KES 650,000", generatedDescription: "Next to Mirira primary and secondary school Water and electricity on site ready title deed Ideal for residential and commercial development" },
  "land-for-sale-muranga-kes-850-000": { title: "1/8 Acre land for sale,Muranga", description: null, generatedTitle: "Land for Sale in Muranga \u2014 KES 850,000", generatedDescription: "Located 800 meters from kiambirwa tarmac With ready title deed Water and electricity on site 15 minutes from muranga town" },
  "land-for-sale-mombasa-kes-350-000-000": { title: "Greenwood, Nyali, 2.7 acres", description: null, generatedTitle: "Land for Sale in Mombasa \u2014 KES 350,000,000", generatedDescription: "Private Beach 2.7 acres" },
  "land-for-sale-kisumu-kes-4-000-000": { title: "Lakeview land for sale,Paga Beach,Kisumu", description: null, generatedTitle: "Land for Sale in Kisumu \u2014 KES 4,000,000", generatedDescription: "The land is located in Paga Beach Kanyawegi, Kisumu west Serene environment and growing residential development It has ready title deed All social amenities available" },
  "house-for-sale-nairobi-kes-840-000": { title: "Joska", description: null, generatedTitle: "House for Sale in Nairobi \u2014 KES 840,000", generatedDescription: "Ready tittle deeds" },
  "house-for-sale-mombasa-road-kes-400-000": { title: "Lukenya Girls High school area", description: null, generatedTitle: "House for Sale in Mombasa Road \u2014 KES 400,000", generatedDescription: "Ready tittle deeds 15mins from Mombasa Road 40 by 80" },
  "land-for-sale-marina-kes-500-000": { title: "1/8 acre, laikipia plot for sale, Nyeri-Nanyuki highway.", description: null, generatedTitle: "Land for Sale in Marina \u2014 KES 500,000", generatedDescription: "1/8 acre plot for sale In Nyeri-Nyahururu highway Well developed area with water, electricity and other social amenities For residential and commercial use" },
  "land-for-sale-nyeri-nanyuki-highway-kes-800-000": { title: "1/8 acre,Chaka,Nyeri-Nanyuki highway", description: null, generatedTitle: "Land for Sale in Nyeri-Nanyuki Highway \u2014 KES 800,000", generatedDescription: "1/8 acre ata Chaka,karicheni area, Nyeri-Nanyuki highway Opposite kieni technical Close to nyeri junior academy Few minutes from Chaka town Ideal for residential homes" },
  "house-for-sale-solio-village-4-laikipia-kes-430-000": { title: "Solio village,Nyeri-Nyahururu highway", description: null, generatedTitle: "House for Sale in Solio Village 4,laikipia \u2014 KES 430,000", generatedDescription: "1/8 acre plot in solio village 4 Just 5 minutes from Nyeri nyahururu highway. Adjacent to chief office Water available Electricity connected" },
  "house-for-sale-malindi-kes-975-000": { title: "Airport view Garden", description: null, generatedTitle: "House for Sale in Malindi \u2014 KES 975,000", generatedDescription: "2km from Malindi Town" },
  "house-for-sale-matuu-kes-300-000": { title: "Shiloh Garden", description: null, generatedTitle: "House for Sale in Matuu \u2014 KES 300,000", generatedDescription: "Matuu, Kivandini" },
  "house-for-sale-kilimambogo-kes-400-000": { title: "Tulivu Garden Phase 5", description: null, generatedTitle: "House for Sale in Kilimambogo \u2014 KES 400,000", generatedDescription: "35 mins from Thika, 100m from the mainroad" },
  "house-for-sale-juja-kes-800-000": { title: "Bliss Garden phase 8", description: null, generatedTitle: "House for Sale in Juja \u2014 KES 800,000", generatedDescription: "Juja farm athi, 15 mins drive from Juja Town" },
  "land-for-sale-nyeri-kes-650-000": { title: "Land half acre", description: null, generatedTitle: "Land for Sale in Nyeri \u2014 KES 650,000", generatedDescription: "You can build, farm or grazing animals. The soil is great" },
  "land-for-sale-malindi-kes-310-000": { title: "Prime land,in acres, in Malindi", description: null, generatedTitle: "Land for Sale in Malindi \u2014 KES 310,000", generatedDescription: "The land is perfectly situated near baricho highway, Malindi town,it's suitable for farming, building your dream house or retire home.an acre goes for 310k only" },
  "land-for-sale-matuu-kes-275-000-2": { title: "50 by 100 Prime Plots,Matuu", description: null, generatedTitle: "Land for Sale in Matuu \u2014 KES 275,000", generatedDescription: "50 by 100 Land is fertile,well accessible, located in a peaceful growing area.Ideal for building your home or starting agribusiness." },
  "land-for-sale-kitengela-reserve-kes-40-000-000": { title: "land", description: null, generatedTitle: "Land for Sale in Kitengela Reserve \u2014 KES 40,000,000", generatedDescription: "10 acres land on sale at kitrngela reserve 10 km from kitengela national bank ideal for school agriculture etc @ 4om" },
  "house-for-sale-kisanju-kes-10-000-000": { title: "title", description: null, generatedTitle: "House for Sale in Kisanju \u2014 KES 10,000,000", generatedDescription: "10 acres land for sale at kisanju 60 metres from namanga higway" },
  "house-for-sale-kitengela-kes-9-500-000": { title: "Muigai Estate, Kitengela", description: null, generatedTitle: "House for Sale in Kitengela \u2014 KES 9,500,000", generatedDescription: "I/2 acre at Muigai Estate, Kitengela. 100m from Namanga Rd" },
  "land-for-sale-kitengela-kes-2-400-000": { title: "Plot at Muigai Estate", description: null, generatedTitle: "Land for Sale in Kitengela \u2014 KES 2,400,000", generatedDescription: "1/8 acre 200m from Namanga Rd, with Perimeter wall and ready title." }
};

// prisma/orphan-agents-data.ts
var ORPHAN_AGENTS = {
  "apartment-to-let-kiambu-kiambu-kes-17-000-month": { phone: "+254745446940", email: "maggymuthue102@gmail.com", name: "Margaret Muthue Munene", src: "property" },
  "house-to-let-kiambu-kiambu-kes-60-000-month": { phone: "+254745446940", email: "maggymuthue102@gmail.com", name: "Margaret Muthue Munene", src: "property" },
  "house-to-let-nairobi-nairobi-kes-70-000-month": { phone: "+254712244439", email: "zipporahumile@gmail.com", name: "Zipporah Umile", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-14-000-month": { phone: "+254759310097", email: "violetodhiambo@gmail.com", name: "Violet Odhiambo", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-8-000-month": { phone: "+254759310097", email: "violetodhiambo@gmail.com", name: "Violet Odhiambo", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-11-000-month": { phone: "+254745903311", email: "khalifwardere@gmail.com", name: "Khalif Wardere", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-8-000-month-2": { phone: "+254745903311", email: "khalifwardere@gmail.com", name: "Khalif Wardere", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month": { phone: "+254757793027", email: "martinwangechi@gmail.com", name: "Martin Wangechi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-17-000-month": { phone: "+254757793027", email: "martinwangechi@gmail.com", name: "Martin Wangechi", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-9-000-month": { phone: "+254757912939", email: "stephkikuvi963@gmail.com", name: "Stephen Muthama Kikuvi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-2": { phone: "+254745119459", email: "bomaluxe@gmail.com", name: "BOMALUXE PROPERTIES", src: "property" },
  "house-to-let-nairobi-nairobi-kes-250-000-month": { phone: "+254706442713", email: "lynnmoraa@gmail.com", name: "Lynn Moraa", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-7-500-month": { phone: "+254706442713", email: "lynnmoraa@gmail.com", name: "Lynn Moraa", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-85-000-000": { phone: "+254702791651", email: "norahmutwora@gmail.com", name: "Norah Mutwora", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-80-000-000": { phone: "+254702791651", email: "norahmutwora@gmail.com", name: "Norah Mutwora", src: "property" },
  "apartment-to-let-karen-karen-kes-35-000-month": { phone: "+254700204403", email: "oliseabich@gmail.com", name: "Brian", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-11-800-000": { phone: "+254794455283", email: "mwangilornahofficial@gmail.com", name: "Lornah Mwangi", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-156-000-000": { phone: "+254794455283", email: "mwangilornahofficial@gmail.com", name: "Lornah Mwangi", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-5-500-month": { phone: "+254790064984", email: "muli14@gmail.com", name: "Muli Munguti", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-11-000-month": { phone: "+254790064984", email: "muli14@gmail.com", name: "Muli Munguti", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-7-000-month": { phone: "+254725885335", email: "njiirupatrick57@gmail.com", name: "Patrick Njiiru", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-8-500-month": { phone: "+254725885335", email: "njiirupatrick57@gmail.com", name: "Patrick Njiiru", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-3": { phone: "+25496821718", email: "estheromutole06@gmail.com", name: "Esther Omutole", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-7-000-month-2": { phone: "+25496821718", email: "estheromutole06@gmail.com", name: "Esther Omutole", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-8-500-month-2": { phone: "+254705895736", email: "anthonymwangi001@gmail.com", name: "Anthony Mwangi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-18-000-month": { phone: "+254705895736", email: "anthonymwangi001@gmail.com", name: "Anthony Mwangi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month": { phone: "+254700178308", email: "carolinembiriri@gmail.com", name: "Caroline Mbiriri", src: "property" },
  "apartment-to-let-kinoo-ruaka-kinoo-ruaka-kes-14-000-month": { phone: "+254700178308", email: "carolinembiriri@gmail.com", name: "Caroline Mbiriri", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000": { phone: "+254721284327", email: "lindakendi@gmail.com", name: "Linda Kendi Arimi", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-15-000-000": { phone: "+254721284327", email: "lindakendi@gmail.com", name: "Linda Kendi Arimi", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-18-000-000": { phone: "+254111849219", email: "danielkariithi@gmail.com", name: "Daniel Kariithi", src: "property" },
  "house-to-let-nairobi-nairobi-kes-180-000-month": { phone: "+254111849219", email: "danielkariithi@gmail.com", name: "Daniel Kariithi", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-6-800-month": { phone: "0117418724", email: "collowanjala22@gmail.com", name: "Collins Wanjala Simbauni", src: "property" },
  "apartment-to-let-juja-juja-kes-8-000-month": { phone: "0117418724", email: "collowanjala22@gmail.com", name: "Collins Wanjala Simbauni", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-12-000-month": { phone: "+254795349364", email: "wambokams@gmail.com", name: "Recheal Wangui Kamau", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-3-600-month": { phone: "+254795349364", email: "wambokams@gmail.com", name: "Recheal Wangui Kamau", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-85-000-month": { phone: "+254105544091", email: "priscillahmutundu@gmail.com", name: "Priscilla Mutundu", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-6-000-month": { phone: "+254105544091", email: "priscillahmutundu@gmail.com", name: "Priscilla Mutundu", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-50-000-month": { phone: "+254740759689", email: "muchiriann057@gmail.com", name: "Ann Muchiri", src: "property" },
  "apartment-to-let-mombasa-mombasa-kes-15-000-month": { phone: "+254740759689", email: "muchiriann057@gmail.com", name: "Ann Muchiri", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-4-500-month": { phone: "+254706379455", email: "gabnjoroge@gmail.com", name: "Gabriel Njoroge Nganga", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-5-500-month-2": { phone: "+254706379455", email: "gabnjoroge@gmail.com", name: "Gabriel Njoroge Nganga", src: "property" },
  "apartment-to-let-roysambu-roysambu-kes-20-000-month": { phone: "+254700204403", email: "oliseabich@gmail.com", name: "Brian", src: "property" },
  "apartment-to-let-kahawa-west-kahawa-west-kes-25-000-month": { phone: "+254700204403", email: "oliseabich@gmail.com", name: "Brian", src: "property" },
  "apartment-to-let-2-bedrooms-2-bedrooms-kes-30-000-month": { phone: "+254741418874", email: "theodoreangela200@gmail.com", name: "Gekara", src: "property" },
  "apartment-to-let-2-bedroom-2-bedroom-kes-26-000-month": { phone: "+254741418874", email: "theodoreangela200@gmail.com", name: "Gekara", src: "property" },
  "apartment-to-let-kiserian-kiserian-kes-27-000-month": { phone: "+254741418874", email: "theodoreangela200@gmail.com", name: "Gekara", src: "property" },
  "apartment-to-let-rongai-rongai-kes-48-000-month": { phone: "+254741418874", email: "theodoreangela200@gmail.com", name: "Gekara", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-14-000-month": { phone: "+254795347227", email: "vickmasil@gmail.com", name: "Victor Masila Ndolo", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-6-500-month": { phone: "+254795347227", email: "vickmasil@gmail.com", name: "Victor Masila Ndolo", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-2": { phone: "0112288818", email: "lydianyakundi@gmail.com", name: "Lydia Nyakundi", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-11-000-month-2": { phone: "+254732317248", email: "gichiajohnsy14@gmail.com", name: "Johnson kimani Gichia", src: "property" },
  "apartment-to-let-rongai-rongai-kes-48-000-month-2": { phone: "+254741418874", email: "theodoreangela200@gmail.com", name: "Gekara", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-30-000-month": { phone: "+254722435921", email: "bethmwas102@gmail.com", name: "Beth Muringi", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-13-500-month": { phone: "+254722435921", email: "bethmwas102@gmail.com", name: "Beth Muringi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month": { phone: "+254720521983", email: "hamisiabubakar@gmail.com", name: "Hamisi Abubakar", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-5-000-month": { phone: "+254720521983", email: "hamisiabubakar@gmail.com", name: "Hamisi Abubakar", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-40-000-month": { phone: "+254700518858", email: "euvinalislipwoni@gmail.com", name: "Euvinalis Lipwoni", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-37-000-000": { phone: "+254790114453", email: "agripphina@gmail.com", name: "Agrippina Imbenzi", src: "property" },
  "house-to-let-nairobi-nairobi-kes-450-000-month": { phone: "+254790114453", email: "agripphina@gmail.com", name: "Agrippina Imbenzi", src: "property" },
  "house-to-let-nairobi-nairobi-kes-200-000-month": { phone: "+254719735269", email: "fredhegen@gmail.com", name: "Fred Hegen", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-4": { phone: "+254719735269", email: "fredhegen@gmail.com", name: "Fred Hegen", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-2": { phone: "+254703830625", email: "edwinonchangu@gmail.com", name: "Edwin Onchangu", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-3": { phone: "+254703830625", email: "edwinonchangu@gmail.com", name: "Edwin Onchangu", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-2": { phone: "+254728535607", email: "sheilajemutai@gmail.com", name: "Sheillah Jemutai", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-3": { phone: "+254728535607", email: "sheilajemutai@gmail.com", name: "Sheillah Jemutai", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-9-000-000": { phone: "+254757032248", email: "vienmugambi@gmail.com", name: "Vien Mugambi", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-10-000-000": { phone: "+254757032248", email: "vienmugambi@gmail.com", name: "Vien Mugambi", src: "property" },
  "apartment-to-let-witeithie-witeithie-kes-25-000-month": { phone: "+254745307367", email: "wanyonyiflo69@gmail.com", name: "Florence wanyonyi", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-12-000-000": { phone: "+254722101569", email: "irenenjoki01@gmail.com", name: "Irene Njoki", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-165-000-month": { phone: "+254722101569", email: "irenenjoki01@gmail.com", name: "Irene Njoki", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-10-000-month": { phone: "+254745307367", email: "wanyonyiflo69@gmail.com", name: "Florence wanyonyi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-235-000-month": { phone: "+254732324000", email: "gichiasamuel66@gmail.com", name: "Samuel Gichia", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-50-000-000": { phone: "+254732324000", email: "gichiasamuel66@gmail.com", name: "Samuel Gichia", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-21-000-000": { phone: "+254714185611", email: "daverestmanagement@gmail.com", name: "David Githinji", src: "property" },
  "house-to-let-nairobi-nairobi-kes-100-000-month": { phone: "+254718231790", email: "valmamuhanda@gmail.com", name: "Velma Muhandachi", src: "property" },
  "house-to-let-nairobi-nairobi-kes-150-000-month": { phone: "+254718231790", email: "valmamuhanda@gmail.com", name: "Velma Muhandachi", src: "property" },
  "house-for-sale-kiambu-kiambu-kes-125-000-000": { phone: "+254702393476", email: "margaretikahu01@gmail.com", name: "Margaret Ikahu", src: "property" },
  "house-for-sale-kiambu-kiambu-kes-13-800-000": { phone: "+254702393476", email: "margaretikahu01@gmail.com", name: "Margaret Ikahu", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-190-000-000": { phone: "+254180066165", email: "periskuria66@gmail.com", name: "Peris kuria", src: "property" },
  "house-for-sale-kiambu-kiambu-kes-6-850-000": { phone: "+254180066165", email: "periskuria66@gmail.com", name: "Peris kuria", src: "property" },
  "house-to-let-nairobi-nairobi-kes-100-000-month-2": { phone: "+254701714924", email: "bilhalughata@gmail.com", name: "Bilha Lung&#039;ata", src: "property" },
  "house-to-let-nairobi-nairobi-kes-80-000-month": { phone: "+254701714924", email: "bilhalughata@gmail.com", name: "Bilha Lung&#039;ata", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-5": { phone: "+254794700225", email: "graceodhiambo@gmail.com", name: "Grace Odhiambo", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-6": { phone: "+254794700225", email: "graceodhiambo@gmail.com", name: "Grace Odhiambo", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-4": { phone: "+254758891649", email: "joanobusuru@gmail.com", name: "Joan Obusuru", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-55-000-month": { phone: "+254758891649", email: "joanobusuru@gmail.com", name: "Joan Obusuru", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month": { phone: "+254723810872", email: "sheilamulinya@gmail.com", name: "Sheillah Mulinya", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-17-000-month-2": { phone: "+254723810872", email: "sheilamulinya@gmail.com", name: "Sheillah Mulinya", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-7-000-month": { phone: "+254769688033", email: "wangechifaithofficial@gmail.com", name: "Faith Mwangi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-5": { phone: "+254769688033", email: "wangechifaithofficial@gmail.com", name: "Faith Mwangi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-60-000-month": { phone: "+254711482726", email: "lucynjuguna01@gmail.com", name: "Lucy Njuguna", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-6": { phone: "+254711482726", email: "lucynjuguna01@gmail.com", name: "Lucy Njuguna", src: "property" },
  "apartment-to-let-kisii-kisii-kes-5-000-month": { phone: "+254724110660", email: "dolphinemoraa@gmail.com", name: "Dolphine Moraa", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-16-000-month": { phone: "+254722729594", email: "marthakiarie@gmail.com", name: "Martha Kiarie", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-60-000-month-2": { phone: "+254722729594", email: "marthakiarie@gmail.com", name: "Martha Kiarie", src: "property" },
  "house-to-let-nairobi-nairobi-kes-500-000-month": { phone: "+254799612462", email: "jentrixhegen@gmail.com", name: "Jentrix Hegen", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-100-000-month": { phone: "+254799612462", email: "jentrixhegen@gmail.com", name: "Jentrix Hegen", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-8-500-000": { phone: "+254722623758", email: "peterkariuki@gmail.com", name: "Peter Kariuki", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-26-000-month": { phone: "+254700204403", email: "oliseabich@gmail.com", name: "Brian", src: "property" },
  "house-to-let-kiambu-kiambu-kes-85-000-month": { phone: "+254700204403", email: "oliseabich@gmail.com", name: "Brian", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-4": { phone: "+254712381808", email: "rhodasinga@gmail.com", name: "Rhoda Singa", src: "property" },
  "apartment-for-sale-nairobi-nairobi-kes-15-000-000": { phone: "+254712381808", email: "rhodasinga@gmail.com", name: "Rhoda Singa", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000": { phone: "+254721632417", email: "nancyndegwa@gmail.com", name: "Nancy Wambui Ndegwa", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000-2": { phone: "+254721632417", email: "nancyndegwa@gmail.com", name: "Nancy Wambui Ndegwa", src: "property" },
  "house-to-let-nairobi-nairobi-kes-250-000-month-2": { phone: "+254714640010", email: "tabithanjeri@gmail.com", name: "Tabitha Njeri", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-90-000-month": { phone: "+254714640010", email: "tabithanjeri@gmail.com", name: "Tabitha Njeri", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-120-000-000": { phone: "+254716658830", email: "sharonmwangi@gmail.com", name: "Sharon Mwangi", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-45-000-000": { phone: "+254716658830", email: "sharonmwangi@gmail.com", name: "Sharon Mwangi", src: "property" },
  "apartment-to-let-kisii-kisii-kes-2-500-month": { phone: "+254714170990", email: "dorcaskemuma@gmail.com", name: "Dorcas Kemuma", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-350-000-000": { phone: "+254702572291", email: "susanmungai@gmail.com", name: "Susan Mungai", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-15-000-000-2": { phone: "+254702572291", email: "susanmungai@gmail.com", name: "Susan Mungai", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-25-000-000": { phone: "+254724958577", email: "seranduta@gmail.com", name: "Seralynette Nduta", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-15-000-000-3": { phone: "+254724958577", email: "seranduta@gmail.com", name: "Seralynette Nduta", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month": { phone: "+254714185611", email: "daverestmanagement@gmail.com", name: "David Githinji", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month-2": { phone: "+254714185611", email: "daverestmanagement@gmail.com", name: "David Githinji", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000-3": { phone: "+254704163017", email: "emilymbithe@gmail.com", name: "Emily Mbithe", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000-4": { phone: "+254704163017", email: "emilymbithe@gmail.com", name: "Emily Mbithe", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-7": { phone: "+254742606976", email: "shanicewanjiru@gmail.com", name: "Shanice Wanjiru", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month-3": { phone: "+254742606976", email: "shanicewanjiru@gmail.com", name: "Shanice Wanjiru", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-2": { phone: "+254745784787", email: "lizkimani@gmail.com", name: "Liz Kimani", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-7": { phone: "+254745784787", email: "lizkimani@gmail.com", name: "Liz Kimani", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-3": { phone: "+254723246625", email: "gracengei@gmail.com", name: "Grace Ngei", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-8": { phone: "+254723246625", email: "gracengei@gmail.com", name: "Grace Ngei", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-16-000-month-2": { phone: "+254706512052", email: "rufusruku@gmail.com", name: "Rufus Ruku", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-16-000-month-3": { phone: "+254706512052", email: "rufusruku@gmail.com", name: "Rufus Ruku", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-9-500-month": { phone: "+254725511504", email: "samuelnjoroge@gmail.com", name: "Samuel Njoroge", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-3": { phone: "+254725511504", email: "samuelnjoroge@gmail.com", name: "Samuel Njoroge", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-60-000-month-3": { phone: "+254768255079", email: "slyviamuthoni@gmail.com", name: "Slyvia Muthoni", src: "property" },
  "house-to-let-nairobi-nairobi-kes-150-000-month-2": { phone: "+254768255079", email: "slyviamuthoni@gmail.com", name: "Slyvia Muthoni", src: "property" },
  "house-to-let-nairobi-nairobi-kes-585-000-month": { phone: "+254708691751", email: "wairimuhellen@gmail.com", name: "Hellen Wairimu", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-150-000-000": { phone: "+254708691751", email: "wairimuhellen@gmail.com", name: "Hellen Wairimu", src: "property" },
  "house-to-let-nairobi-nairobi-kes-420-000-month": { phone: "+254727930026", email: "fridahngina@gmail.com", name: "Fridah Ngina", src: "property" },
  "house-to-let-nairobi-nairobi-kes-500-000-month-2": { phone: "+254727930026", email: "fridahngina@gmail.com", name: "Fridah Ngina", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-18-000-month-2": { phone: "+254717570234", email: "mercymuthoni01@gmail.com", name: "MercyMuthoni", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-15-000-month": { phone: "+254717570234", email: "mercymuthoni01@gmail.com", name: "MercyMuthoni", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month": { phone: "+254791993878", email: "waruinuesther@gmail.com", name: "Esther Waruinu", src: "property" },
  "apartment-to-let-eldoret-eldoret-kes-6-000-month": { phone: "+254791993878", email: "waruinuesther@gmail.com", name: "Esther Waruinu", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-4": { phone: "+254723893867", email: "samuelnjuguna01@gmail.com", name: "Samuel Njuguna", src: "property" },
  "apartment-to-let-nyahururu-nyahururu-kes-30-000-month": { phone: "+254723893867", email: "samuelnjuguna01@gmail.com", name: "Samuel Njuguna", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-21-000-000-2": { phone: "+254724586601", email: "christineringa@gmail.com", name: "Christine Waringa", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-27-000-000": { phone: "+254724586601", email: "christineringa@gmail.com", name: "Christine Waringa", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-7-500-month-2": { phone: "+254104870847", email: "rachaelfaith001@gmail.com", name: "Rachael Faith", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-2": { phone: "+254104870847", email: "rachaelfaith001@gmail.com", name: "Rachael Faith", src: "property" },
  "apartment-to-let-naivasha-naivasha-kes-32-000-month": { phone: "+254710266957", email: "celynnimmo@gmail.com", name: "Jane wairimu", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month-4": { phone: "+254722656344", email: "jamesmwangi@gmail.com", name: "James Mwangi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-22-000-month": { phone: "+254722656344", email: "jamesmwangi@gmail.com", name: "James Mwangi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-3": { phone: "+254746676097", email: "ericnjeri@gmail.com", name: "Eric Njeri", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-5": { phone: "+254746676097", email: "ericnjeri@gmail.com", name: "Eric Njeri", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-4": { phone: "+254706445801", email: "jamesndoch10@gmail.com", name: "James mwirigi", src: "property" },
  "apartment-for-sale-nairobi-nairobi-kes-70-000-000": { phone: "+254726807866", email: "susankiarie@gmail.com", name: "Susan Kiarie", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-25-000-000-2": { phone: "+254726807866", email: "susankiarie@gmail.com", name: "Susan Kiarie", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-6-500-month-2": { phone: "+254712899459", email: "marymuli@gmail.com", name: "Mary Muli", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-14-000-month-2": { phone: "+254712899459", email: "marymuli@gmail.com", name: "Mary Muli", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-120-000-month": { phone: "+254714376377", email: "lucywambui@gmail.com", name: "Lucy Wambui", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-100-000-000": { phone: "+254708798654", email: "ruthwamo@gmail.com", name: "Ruth Wamo Brooks", src: "property" },
  "house-to-let-nairobi-nairobi-kes-250-000-month-3": { phone: "+254708798654", email: "ruthwamo@gmail.com", name: "Ruth Wamo Brooks", src: "property" },
  "house-to-let-nairobi-nairobi-kes-20-000-month": { phone: "+254722589563", email: "victoriaslimited@gmail.com", name: "Geoffrey Muchiri", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-14-000-month-3": { phone: "+254796122008", email: "soniawaters019@gmail.com", name: "Evans Njuguna", src: "property" },
  "house-for-sale-kiambu-kiambu-kes-25-000-000": { phone: "+254706365166", email: "nkathacatherine@gmail.com", name: "Catherine Nkatha", src: "property" },
  "house-to-let-kiambu-kiambu-kes-250-000-month": { phone: "+254706365166", email: "nkathacatherine@gmail.com", name: "Catherine Nkatha", src: "property" },
  "house-to-let-nairobi-nairobi-kes-15-000-month": { phone: "+254722589563", email: "victoriaslimited@gmail.com", name: "Geoffrey Muchiri", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-150-000-month": { phone: "+254722397559", email: "johngithinji@gmail.com", name: "John Githinji", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-65-000-month": { phone: "+254722397559", email: "johngithinji@gmail.com", name: "John Githinji", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-60-000-month-4": { phone: "+254724625927", email: "josephmaina@gmail.com", name: "Joseph Maina", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-45-000-month": { phone: "+254724625927", email: "josephmaina@gmail.com", name: "Joseph Maina", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-18-000-month-3": { phone: "+254728596903", email: "jonathanirrah@gmail.com", name: "Jonathan Irrah", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-17-000-month-3": { phone: "+254728596903", email: "jonathanirrah@gmail.com", name: "Jonathan Irrah", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-26-000-000": { phone: "+254708369035", email: "gladwellmuthoni@gmail.com", name: "Gladwell Muthoni", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-50-000-month-2": { phone: "+254708369035", email: "gladwellmuthoni@gmail.com", name: "Gladwell Muthoni", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-250-000-000": { phone: "+254108975100", email: "mwaiveekey02@gmail.com", name: "Naomi Mwaura", src: "property" },
  "house-for-sale-laikipia-laikipia-kes-30-000-000": { phone: "+254108975100", email: "mwaiveekey02@gmail.com", name: "Naomi Mwaura", src: "property" },
  "apartment-to-let-kisii-kisii-kes-10-000-month": { phone: "+254730630262", email: "linetmariga@gmail.com", name: "Linet Mariga", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-240-500-000": { phone: "+254731425229", email: "bensonmwihaki001@gmail.com", name: "Benson Njuguna", src: "property" },
  "house-for-sale-kiambu-kiambu-kes-13-600-000": { phone: "+254731425229", email: "bensonmwihaki001@gmail.com", name: "Benson Njuguna", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-7-500-month-3": { phone: "+254781873114", email: "carolynecchepchirchir@gmail.com", name: "Carolyne Chepchirchir", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-7-500-month-4": { phone: "+254702059836", email: "josephthuo66@gmail.com", name: "Joseph Thuo", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-11-000-month-2": { phone: "+254702059836", email: "josephthuo66@gmail.com", name: "Joseph Thuo", src: "property" },
  "apartment-to-let-kisii-kisii-kes-18-000-month": { phone: "+254720951490", email: "omwengaleonidah@gmail.com", name: "Leonidah Omwenga", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-5": { phone: "+254722819546", email: "petermunga@gmail.com", name: "Peter Mungah", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-18-000-month-4": { phone: "+254722819546", email: "petermunga@gmail.com", name: "Peter Mungah", src: "property" },
  "house-to-let-kisii-kisii-kes-30-000-month": { phone: "+254713339102", email: "divinahogweti@gmail.com", name: "Divinah Ogweti", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-16-000-month-4": { phone: "+254708440126", email: "wachiraprince@gmail.com", name: "Wachira Prince", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-30-000-month": { phone: "+254708440126", email: "wachiraprince@gmail.com", name: "Wachira Prince", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-150-000-000-2": { phone: "+254797804439", email: "kelvinodhiambo@gmail.com", name: "Kelvin Odhiambo", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-43-000-000": { phone: "+254797804439", email: "kelvinodhiambo@gmail.com", name: "Kelvin Odhiambo", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-600-000-000": { phone: "+254786848402", email: "annnjoki01@gmail.com", name: "Ann Njoki", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-200-000-000": { phone: "+254786848402", email: "annnjoki01@gmail.com", name: "Ann Njoki", src: "property" },
  "house-to-let-nairobi-nairobi-kes-450-000-month-2": { phone: "+245717964029", email: "winniekendi55@gmail.com", name: "Winnie Kendi", src: "property" },
  "house-to-let-nairobi-nairobi-kes-420-000-month-2": { phone: "+245717964029", email: "winniekendi55@gmail.com", name: "Winnie Kendi", src: "property" },
  "apartment-to-let-kisii-kisii-kes-10-000-month-2": { phone: "+254716130572", email: "barongovictor@gmail.com", name: "Victor Barongo", src: "property" },
  "house-to-let-nairobi-nairobi-kes-120-000-month": { phone: "+254724960714", email: "patrickmaina@gmail.com", name: "Patrick karuri", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-16-000-000": { phone: "+254724960714", email: "patrickmaina@gmail.com", name: "Patrick karuri", src: "property" },
  "apartment-to-let-kisii-kisii-kes-7-000-month": { phone: "+254710870771", email: "catherineobwori@gmail.com", name: "0710870770", src: "property" },
  "apartment-to-let-kisii-kisii-kes-8-500-month": { phone: "+254702284251", email: "abigaelkerubo@gmail.com", name: "Abigael Kerubo", src: "property" },
  "apartment-to-let-kisii-kisii-kes-8-000-month": { phone: "+254719237267", email: "moraabenedeth@gmail.com", name: "Benedeth Moraa Omwenga", src: "property" },
  "apartment-to-let-utawala-utawala-kes-10-000-month": { phone: "0793708070", email: "josephkibugu25@gmail.com", name: "Joseph Macharia", src: "property" },
  "house-for-sale-nyeri-nyeri-kes-350-000-000": { phone: "+254721820487", email: "peterchomba@gmail.com", name: "Peter Chomba", src: "property" },
  "apartment-for-sale-nairobi-nairobi-kes-110-000-000": { phone: "+254726602111", email: "puyaproperties@gmail.com", name: "Humphrey Puya", src: "property" },
  "apartment-for-sale-nairobi-nairobi-kes-450-000-000": { phone: "+254726602111", email: "puyaproperties@gmail.com", name: "Humphrey Puya", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-19-000-000": { phone: "+254705104689", email: "wamanjiwambiru@gmail.com", name: "Wamanji Wambiru", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-5": { phone: "+254705104689", email: "wamanjiwambiru@gmail.com", name: "Wamanji Wambiru", src: "property" },
  "apartment-for-sale-kiambu-kiambu-kes-65-000-000": { phone: "+254715420663", email: "eujeniahnjeri@gmail.com", name: "Eujeniah Njeri", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-25-000-000-3": { phone: "+254715420663", email: "eujeniahnjeri@gmail.com", name: "Eujeniah Njeri", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-35-000-month-5": { phone: "+254757617430", email: "harlietmirieri001@gmail.com", name: "Harliet Gesare", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-40-000-month": { phone: "+254757617430", email: "harlietmirieri001@gmail.com", name: "Harliet Gesare", src: "property" },
  "house-to-let-nairobi-nairobi-kes-260-000-month": { phone: "0113669046", email: "valleyviewrealtors@gmail.com", name: "Mourine Mwanthi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-10-000-month-8": { phone: "+254726247021", email: "zippykimathi@gmail.com", name: "Zipporah Kimathi", src: "property" },
  "apartment-to-let-makutano-makutano-kes-5-500-month": { phone: "+254726247021", email: "zippykimathi@gmail.com", name: "Zipporah Kimathi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-5-500-month": { phone: "+254706002183", email: "jamesjenga@gmail.com", name: "James Jenga", src: "property" },
  "apartment-to-let-kilifi-kilifi-kes-9-000-month": { phone: "+254706002183", email: "jamesjenga@gmail.com", name: "James Jenga", src: "property" },
  "house-to-let-nairobi-nairobi-kes-120-000-month-2": { phone: "+254743483900", email: "kelvinmuendo@gmail.com", name: "Kelvin Muendo", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-14-000-000": { phone: "+254743483900", email: "kelvinmuendo@gmail.com", name: "Kelvin Muendo", src: "property" },
  "house-to-let-kisii-kisii-kes-2-500-month": { phone: "+254712802311", email: "jescakemunto@gmail.com", name: "Jesca Kemunto", src: "property" },
  "apartment-to-let-nyeri-nyeri-kes-5-000-month": { phone: "+254719308467", email: "christinewanjiru@gmail.com", name: "Christine Wanjiru", src: "property" },
  "house-to-let-nyeri-nyeri-kes-20-000-month": { phone: "+254719308467", email: "christinewanjiru@gmail.com", name: "Christine Wanjiru", src: "property" },
  "house-for-sale-nyeri-nyeri-kes-4-500-000": { phone: "+254721918172", email: "estherkariuki@gmail.com", name: "Esther Mumbi", src: "property" },
  "house-for-sale-kericho-kericho-kes-10-000-000": { phone: "+254712845827", email: "mercychempkemoi@gmail.com", name: "Mercy Chemptoi", src: "property" },
  "house-to-let-nairobi-nairobi-kes-300-000-month": { phone: "+254722619027", email: "harrietkaari@gmail.com", name: "Harriet kaari", src: "property" },
  "house-to-let-kisii-kisii-kes-2-500-month-2": { phone: "+254796636756", email: "simonpeter@gmail.com", name: "Simon Peter", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-95-000-month": { phone: "+254726011050", email: "isaacezekiel@gmail.com", name: "Isaack ole saitoti", src: "property" },
  "house-to-let-nairobi-nairobi-kes-700-000-month": { phone: "+254722619027", email: "harrietkaari@gmail.com", name: "Harriet kaari", src: "property" },
  "apartment-to-let-kisii-kisii-kes-4-500-month": { phone: "0113147461", email: "nyabokecaroline@gmail.com", name: "Caroline Nyaboke", src: "property" },
  "apartment-to-let-kisii-kisii-kes-8-000-month-2": { phone: "+254707609578", email: "vincentomariba@gmail.com", name: "Vincent Omariba", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-4": { phone: "+254734411934", email: "nelsonkochwa254@gmail.com", name: "Nelson Kochwa", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-6": { phone: "+254734411934", email: "nelsonkochwa254@gmail.com", name: "Nelson Kochwa", src: "property" },
  "house-to-let-nairobi-nairobi-kes-300-000-month-2": { phone: "+254705510994", email: "elizabethmuringi@gmail.com", name: "Elizabeth Muringi", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-200-000-000-2": { phone: "+254705510994", email: "elizabethmuringi@gmail.com", name: "Elizabeth Muringi", src: "property" },
  "house-to-let-diani-diani-kes-10-000-month": { phone: "+254724027781", email: "tonymukere@gmail.com", name: "Tony mukere", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-9-000-month-2": { phone: "+254724731976", email: "rachaelnjeri06@gmail.com", name: "Rachael Njeri", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-15-000-month-2": { phone: "+254724731976", email: "rachaelnjeri06@gmail.com", name: "Rachael Njeri", src: "property" },
  "apartment-to-let-kiambu-kiambu-kes-25-000-month": { phone: "+254757420371", email: "kigeshiemily@gmail.com", name: "Emily", src: "property" },
  "house-for-sale-kiambu-kiambu-kes-13-500-000": { phone: "+254757420371", email: "kigeshiemily@gmail.com", name: "Emily", src: "property" },
  "house-to-let-kisii-kisii-kes-15-000-month": { phone: "+254716183915", email: "osorophillip@gmail.com", name: "Phillip Osoro", src: "property" },
  "apartment-to-let-kisii-kisii-kes-8-500-month-2": { phone: "+254702102722", email: "oliphamagoma@gmail.com", name: "Olipha Magoma", src: "property" },
  "house-to-let-nairobi-nairobi-kes-400-000-month": { phone: "+254711698677", email: "dianarose@gmail.com", name: "Diana Rose Warigia", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-600-000-000-2": { phone: "+254711698677", email: "dianarose@gmail.com", name: "Diana Rose Warigia", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-140-000-000": { phone: "+254724813580", email: "colinemukuha@gmail.com", name: "Coline Wanjiru", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-175-000-month": { phone: "+254707111510", email: "josephnganga@gmail.com", name: "Joseph nganga", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-7-000-000": { phone: "+254707111510", email: "josephnganga@gmail.com", name: "Joseph nganga", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-14-000-000-2": { phone: "+254748221086", email: "loisekanini@gmail.com", name: "Loise Kanini", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-26-000-000-2": { phone: "+254748221086", email: "loisekanini@gmail.com", name: "Loise Kanini", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-44-000-000": { phone: "+254723499852", email: "lucykiarie@gmail.com", name: "Lucy Kiarie", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-23-000-000": { phone: "+254723499852", email: "lucykiarie@gmail.com", name: "Lucy Kiarie", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-15-000-month-7": { phone: "+254712427517", email: "purityngungu@gmail.com", name: "Purity Ngungu", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-10-000-000-2": { phone: "Not provided", email: "Not provided", name: "Not provided", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-27-000-000-2": { phone: "Not provided", email: "Not provided", name: "Not provided", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-90-000-000": { phone: "+254713184777", email: "martinkimondo@gmail.com", name: "Martin kimondo", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-90-000-000-2": { phone: "+254713184777", email: "martinkimondo@gmail.com", name: "Martin kimondo", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-30-000-000-5": { phone: "+254711392818", email: "johnbenson@gmail.com", name: "John Benson", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-15-000-000-4": { phone: "+254711392818", email: "johnbenson@gmail.com", name: "John Benson", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-27-000-000-3": { phone: "+254724998198", email: "jerimiahlechuta@gmail.com", name: "Lechuta", src: "property" },
  "house-for-sale-eldoret-eldoret-kes-30-000-000": { phone: "+254712795573", email: "purityngure@gmail.com", name: "Purity Ngure", src: "property" },
  "land-to-let-mombasa-mombasa-kes-350-000-month": { phone: "+254702059826", email: "snganga549@gmail.com", name: "Simon Kamau", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-6-000-month": { phone: "+254114839213", email: "wanguiruth186@gmail.com", name: "Margaret Wanjiku", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-28-000-month": { phone: "+254114839213", email: "wanguiruth186@gmail.com", name: "Margaret Wanjiku", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-45-000-000-2": { phone: "+254716068535", email: "patrickgikonyo@gmail.com", name: "Patrick Mbuthia", src: "property" },
  "house-for-sale-kitengela-kitengela-kes-30-000-000": { phone: "+254716068535", email: "patrickgikonyo@gmail.com", name: "Patrick Mbuthia", src: "property" },
  "house-for-sale-kisumu-kisumu-kes-65-000-000": { phone: "+254713361125", email: "vincentwaka@gmail.com", name: "Vincent Waka", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-27-000-000-4": { phone: "+254713576049", email: "joycewambui@gmail.com", name: "Joyce Wambui", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-44-000-000-2": { phone: "+254745982016", email: "sandyawour@gmail.com", name: "Sandy Awour", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-23-000-000-2": { phone: "+254768532748", email: "davidnyotta@gmail.com", name: "David", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-13-000-000": { phone: "+254768532748", email: "davidnyotta@gmail.com", name: "David", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-400-000-000": { phone: "+254703315660", email: "leahwangui@gmail.com", name: "Leah Wangui", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-250-000-000-2": { phone: "+254703315660", email: "leahwangui@gmail.com", name: "Leah Wangui", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-140-000-000-2": { phone: "+254141077392", email: "chriskariuki@gmail.com", name: "Samuel Murigi", src: "property" },
  "house-to-let-nairobi-nairobi-kes-380-000-month": { phone: "+254141077392", email: "chriskariuki@gmail.com", name: "Samuel Murigi", src: "property" },
  "house-to-let-nairobi-nairobi-kes-350-000-month": { phone: "+254789930010", email: "victorthamaine@gmail.com", name: "Victor", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-50-000-000-2": { phone: "+254789930010", email: "victorthamaine@gmail.com", name: "Victor", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-120-000-month-2": { phone: "+254717411336", email: "elvisnguyo@gmail.com", name: "Elvis Mathenge", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-12-000-month-9": { phone: "+254717411336", email: "elvisnguyo@gmail.com", name: "Elvis Mathenge", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-25-000-month-6": { phone: "+254795009061", email: "josephnjeri786@gmail.com", name: "Joseph Mwangi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-5": { phone: "+254795009061", email: "josephnjeri786@gmail.com", name: "Joseph Mwangi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-6": { phone: "254723637025", email: "anthonynguyo738@gnail.com", name: "Anthony Nguyo", src: "property" },
  "commercial-to-let-nairobi-nairobi-kes-30-000-month": { phone: "254723637025", email: "anthonynguyo738@gnail.com", name: "Anthony Nguyo", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-350-000-000-2": { phone: "+254754574684", email: "suleimanmurende@gmail.com", name: "Suleiman Murende", src: "property" },
  "apartment-for-sale-kiambu-county-kiambu-county-kes-24-000-000": { phone: "+254754574684", email: "suleimanmurende@gmail.com", name: "Suleiman Murende", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-29-000-000": { phone: "+254716467428", email: "florencemiriti@gmail.com", name: "Florence", src: "property" },
  "house-for-sale-kiambu-county-kiambu-county-kes-81-000-000": { phone: "+254716467428", email: "florencemiriti@gmail.com", name: "Florence", src: "property" },
  "house-for-sale-kiambu-county-kiambu-county-kes-9-000-000": { phone: "+254721830315", email: "leonardangara@gmail.com", name: "Leonard", src: "property" },
  "apartment-for-sale-nairobi-nairobi-kes-32-000-000": { phone: "+254721830315", email: "leonardangara@gmail.com", name: "Leonard", src: "property" },
  "house-to-let-kitengela-kitengela-kes-35-000-month": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: "Nelson Muriuki", src: "property" },
  "house-to-let-kitengela-kitengela-kes-44-000-month": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: "Nelson Muriuki", src: "property" },
  "commercial-to-let-nairobi-nairobi-kes-65-000-month": { phone: "+254758025443", email: "info@pathwayscredit.co.ke", name: "Loise Wangeci", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-6-000-000": { phone: "+254721414136", email: "paulkariithi@gmail.com", name: "Paul", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-10-000-000-3": { phone: "+254721414136", email: "paulkariithi@gmail.com", name: "Paul", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-22-000-month-2": { phone: "+254796006069", email: "brianmbogi9@gmail.com", name: "Brian Osira", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-17-000-month-4": { phone: "+254796006069", email: "brianmbogi9@gmail.com", name: "Brian Osira", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-3-500-000": { phone: "+254723455960", email: "peternyota@gmail.com", name: "Peter", src: "property" },
  "apartment-for-sale-nairobi-nairobi-kes-17-000-000": { phone: "+254723455960", email: "peternyota@gmail.com", name: "Peter", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-7-500-000": { phone: "+254723455960", email: "peternyota@gmail.com", name: "Peter", src: "property" },
  "apartment-to-let-machakos-machakos-kes-12-000-month": { phone: "+254722404597", email: "saidibenjamin@339gmail.com", name: "Saidi Benjamin", src: "property" },
  "house-to-let-kitengela-kitengela-kes-40-000-month": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: "Nelson Muriuki", src: "property" },
  "house-for-sale-nairobi-nairobi-kes-20-000-000-6": { phone: "+254722899288", email: "kabuthiaeric@gmail.com", name: "Robert kabuthia", src: "property" },
  "house-to-let-kitengela-kitengela-kes-50-000-month": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: "Nelson Muriuki", src: "property" },
  "land-for-sale-nairobi-nairobi-kes-80-000-000": { phone: "+254722899288", email: "kabuthiaeric@gmail.com", name: "Robert kabuthia", src: "property" },
  "apartment-for-sale-isinya-kiserian-road-isinya-kiserian-road-kes-3-000-000": { phone: "+254722441928", email: "nguginyota2016@gmail.com", name: "Moses ngugi", src: "property" },
  "apartment-for-sale-kitengela-nonkopir-kitengela-nonkopir-kes-1-700-000": { phone: "+254722441928", email: "nguginyota2016@gmail.com", name: "Moses ngugi", src: "property" },
  "house-for-sale-athiriver-athiriver-kes-45-000-000": { phone: "+254722441928", email: "nguginyota2016@gmail.com", name: "Moses ngugi", src: "property" },
  "house-for-sale-kitengela-kitengela-kes-5-500-000": { phone: "+254722441928", email: "nguginyota2016@gmail.com", name: "Moses ngugi", src: "property" },
  "land-for-sale-machakos-machakos-kes-2-400-000": { phone: "+254720416599", email: "katemutunga@yahoo.com", name: "Cathryn Mutunga", src: "property" },
  "apartment-for-sale-isinya-isinya-kes-3-000-000": { phone: "+254722441928", email: "nguginyota2016@gmail.com", name: "Moses ngugi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-20-000-month-7": { phone: "+254795533445", email: "brianmonari01@gmail.com", name: "Ian Thiga", src: "property" },
  "land-for-sale-ngong-ngong-kes-7-500-000": { phone: "+254721282853", email: "ithgan@gmail.com", name: "Ian Thiga", src: "property" },
  "land-for-sale-kitengela-kitengela-kes-4-500-000": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: "Nelson Muriuki", src: "property" },
  "house-for-sale-kitengela-kitengela-kes-11-000-000": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: "Nelson Muriuki", src: "property" },
  "house-for-sale-kitengela-kitengela-kes-12-000-000": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: "Nelson Muriuki", src: "property" },
  "land-for-sale-kisanju-kisanju-kes-10-000-000": { phone: "+254722441928", email: "nguginyota2016@gmail.com", name: "Moses ngugi", src: "property" },
  "apartment-to-let-nairobi-nairobi-kes-45-month": { phone: "+254718052027", email: "saidibenjamin34@gmail.com", name: "Said Benjamin", src: "property" },
  "land-for-sale-kyanzavi-kyanzavi-kes-7-500-000": { phone: "+254718052027", email: "saidibenjamin34@gmail.com", name: "Said Benjamin", src: "property" },
  "land-for-sale-lamu-lamu-kes-1-000-000": { phone: "Not provided", email: "Not provided", name: "Not provided", src: "property" },
  "house-short-term-rental-nairobi-nairobi": { phone: "+254712244439", email: "zipporahumile@gmail.com", name: "2 bedroom Airbnb,Kaisa Gardens, kileleshwa KES 10,000/night", src: "airbnb" },
  "house-short-term-rental-thika-thika": { phone: "+254757912939", email: "stephkikuvi963@gmail.com", name: "Cozy 1 bedroom Bnbs,Jomoko KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-juja-juja": { phone: "+254732317248", email: "gichiajohnsy14@gmail.com", name: "One bedroom air bnb KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-2": { phone: "0112288818", email: "lydianyakundi@gmail.com", name: "Fully furnished 1 bedroom,Ruaka KES 3,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-3": { phone: "+254700518858", email: "euvinalislipwoni@gmail.com", name: "1 bedroom Airbnb,Kahawa west KES 4,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii": { phone: "+254795891050", email: "jerushakwamboka@gmail.com", name: "Air bnb available at getare kisii KES 1,800/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-2": { phone: "+254726912811", email: "douglasboke@gmail.com", name: "Air bnbs available at jogoo kisii KES 4,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-3": { phone: "+254726912811", email: "douglasboke@gmail.com", name: "Air bnbs available at nyamataro kisii KES 2,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-4": { phone: "+254703831020", email: "damarisbosibori@gmail.com", name: "Air bnbs available at Nyanchwa kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-5": { phone: "+254700516131", email: "rispergisiore@gmail.com", name: "Air bnbs available in keumbu Kisii KES 1,800/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-4": { phone: "+254721771053", email: "alicegatuiri@gmail.com", name: "1 bedroom Airbnb, Seasons,Kasarani KES 3,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-5": { phone: "+254721771053", email: "alicegatuiri@gmail.com", name: "1 bedroom Airbnb, Lumumba drive, Roysambu KES 4,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-6": { phone: "+254725020410", email: "wycliffeomache@gmail.com", name: "Air bnbs available at Nyanchwa kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-7": { phone: "+254759100060", email: "juliakerubo@gmail.com", name: "Air bnbs available in nyankongo kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-8": { phone: "+254715531006", email: "shanzianicole@gmail.com", name: "Air bnb available at minyinkwa kisii KES 2,000/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-6": { phone: "+254720016835", email: "calvinnjenga@gmail.com", name: "1 bedroom Airbnb,waiyaki way KES 8,000/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-7": { phone: "+254720016835", email: "calvinnjenga@gmail.com", name: "1 bedroom Airbnb, Utawala KES 6,500/night", src: "airbnb" },
  "apartment-short-term-rental-nairobi-nairobi": { phone: "+254722623758", email: "peterkariuki@gmail.com", name: "Cozy studio in Kitengela KES 3,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-9": { phone: "+254726071114", email: "mercynyagesoa@gmail.com", name: "Air bnb at getare kisii KES 5,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-10": { phone: "+254713992880", email: "mwakebabake@gmail.com", name: "Air bnb at keroka kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-11": { phone: "+254795915228", email: "liberiusmarube@gmail.com", name: "Air bnb in nyanchwa kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-12": { phone: "+254727404140", email: "sarahnyaboke@gmail.com", name: "Air bnb at nyachenge kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-8": { phone: "+254721680555", email: "sonianjambi@gmail.com", name: "3 bedroom all ensuite, Kilimani KES 15,000/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-9": { phone: "+254721680555", email: "sonianjambi@gmail.com", name: "2 bedroom Airbnb, syokimau KES 5,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-10": { phone: "+254702105879", email: "ericriri@gmail.com", name: "1 bedroom apartment,Kilimani KES 6,500/night", src: "airbnb" },
  "apartment-short-term-rental-nairobi-nairobi-2": { phone: "+254702105879", email: "ericriri@gmail.com", name: "Budget studio apartment,kilimani KES 3,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-11": { phone: "+254714376377", email: "lucywambui@gmail.com", name: "2 bedroom apartment,Hurlighurm KES 9,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-13": { phone: "+254720345676", email: "danielnyanchwaya@gmail.com", name: "Air bnb available in nyankongo Kisii KES 7,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-14": { phone: "+254717025620", email: "boyanimellap@gmail.com", name: "Air bnb available at mwembe kisii KES 6,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-15": { phone: "+254708424850", email: "milcahmachiegwa@gmail.com", name: "Air bnb available at nyatieko kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-16": { phone: "+254704206960", email: "beldineondara@gmail.com", name: "Air bnbs available at suneka kisii KES 3,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-17": { phone: "+254704322160", email: "deniqueemily@gmail.com", name: "Air bnb available in kisii nyanchwa KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-18": { phone: "+254746037340", email: "mosintoobiyogo@gmail.com", name: "Air bnb available in kisii KES 2,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-19": { phone: "+254746037340", email: "mosintoobiyogo@gmail.com", name: "Air bnb available in kisii KES 2,000/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-12": { phone: "+254714745838", email: "shadrackokata@gmail.com", name: "2 bedroom, Kilimani KES 10,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-13": { phone: "+254714745838", email: "shadrackokata@gmail.com", name: "2 bedroom in Kileleshwa KES 11,000/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-14": { phone: "+254715835385", email: "rosetom@gmail.com", name: "Airbnb in golden park apartments, kilimani KES 6,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-15": { phone: "+254715835385", email: "rosetom@gmail.com", name: "Classy 1 bedroom, kilimani,yaya center KES 6,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-20": { phone: "+254707609578", email: "vincentomariba@gmail.com", name: "Air bnbs at nyatieko kisii KES 2,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-21": { phone: "+254716183915", email: "osorophillip@gmail.com", name: "Air bnbs available at suneka kisii KES 3,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-22": { phone: "+254702102722", email: "oliphamagoma@gmail.com", name: "Air bnbs available at keroka kisii KES 2,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-23": { phone: "+254715126362", email: "eznamoraa@gmail.com", name: "Air bnbs available at egesa kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-24": { phone: "0113147461", email: "nyabokecaroline@gmail.com", name: "Air bnbs available at minyinkwa kisii KES 2,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-25": { phone: "+254796636756", email: "simonpeter@gmail.com", name: "Air bnbs available at milimani kisii KES 3,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-26": { phone: "+254719237267", email: "moraabenedeth@gmail.com", name: "Air bnbs available at nyamataro kisii KES 2,000/night", src: "airbnb" },
  "house-short-term-rental-kisii-kisii-27": { phone: "+254712802311", email: "jescakemunto@gmail.com", name: "Air bnbs at Nyanchwa kisii KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-16": { phone: "+254781873114", email: "carolynecchepchirchir@gmail.com", name: "Comfy Airbnb in Kilimani KES 7,500/night", src: "airbnb" },
  "house-short-term-rental-nyeri-nyeri": { phone: "+254721918172", email: "estherkariuki@gmail.com", name: "Elegant 1 bedroom Airbnb KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-kericho-kericho": { phone: "+254712845827", email: "mercychempkemoi@gmail.com", name: "Elegant one bedroom in Kericho KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-othaya-othaya": { phone: "+254724027781", email: "tonymukere@gmail.com", name: "Othaya Farm House KES 5,000/night", src: "airbnb" },
  "apartment-short-term-rental-nairobi-nairobi-3": { phone: "+254724813580", email: "colinemukuha@gmail.com", name: "Altra Modern studio,Balozi suites, South B KES 3,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-17": { phone: "+254712427517", email: "purityngungu@gmail.com", name: "1 bedroom Airbnb in Utawala KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-mombasa-mombasa": { phone: "+254798031467", email: "shahhwanjiru@gmail.com", name: "Shan homes KES 48,000/night", src: "airbnb" },
  "house-short-term-rental-mombasa-mombasa-2": { phone: "+254724998198", email: "jerimiahlechuta@gmail.com", name: "1 bedroom Airbnb,Nyali road KES 3,500/night", src: "airbnb" },
  "house-short-term-rental-eldoret-eldoret": { phone: "+254712795573", email: "purityngure@gmail.com", name: "Stylish Airbnb, Eldoret town Price on request", src: "airbnb" },
  "house-short-term-rental-mombasa-mombasa-3": { phone: "+254715649628", email: "asunabryo@gmail.com", name: "Comfy Airbnb KES 23,000/night", src: "airbnb" },
  "house-short-term-rental-mombasa-mombasa-4": { phone: "+254715649628", email: "asunabryo@gmail.com", name: "Comfy 1 bedroom Airbnb KES 15,000/night", src: "airbnb" },
  "apartment-short-term-rental-nairobi-nairobi-4": { phone: "+254745982016", email: "sandyawour@gmail.com", name: "Stylish Studio,OJ, Membley KES 2,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-18": { phone: "+254713576049", email: "joycewambui@gmail.com", name: "Cozy 1 bedroom, Roysambu, Thika road KES 3,000/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-19": { phone: "+254703200545", email: "martinguandaru@gmail.com", name: "Cozy 1 bedroom Airbnb KES 5,000/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-20": { phone: "+254795429825", email: "winniekimaru17@gmail.com", name: "Cozy studios KES 3,500/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-21": { phone: "0112280387", email: "martinmiriti@gmail.com", name: "Luxurious 1 bedroom Airbnb in Kilimani, Nairobi KES 7,000/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-22": { phone: "+254795429825", email: "winniekimaru17@gmail.com", name: "BT Homestay Airbnb KES 3,000/night", src: "airbnb" },
  "apartment-short-term-rental-nairobi-nairobi-5": { phone: "+254708896536", email: "ianowour@gmail.com", name: "Cosy studio,Roysambu,Thika road KES 2,800/night", src: "airbnb" },
  "apartment-short-term-rental-nairobi-nairobi-6": { phone: "+254708896536", email: "ianowour@gmail.com", name: "Cosy studio in Lumumba Drive, TRM KES 3,200/night", src: "airbnb" },
  "house-short-term-rental-nairobi-nairobi-23": { phone: "+254728250932", email: "annenduta308@gmail.com", name: "Cozy 3 bedroom KES 10,000/night", src: "airbnb" },
  "apartment-short-term-rental-nairobi-nairobi-7": { phone: "+254728250932", email: "annenduta308@gmail.com", name: "Cozy studio south B KES 2,500/night", src: "airbnb" },
  "land-for-sale-chaka-chaka": { phone: "+254753764680", email: "valentiakimani@gmail.com", name: null, src: "land" },
  "commercial-for-sale-chaka-town-chaka-town": { phone: "+254753764680", email: "valentiakimani@gmail.com", name: null, src: "land" },
  "land-for-sale-karimi-area-sagana-karimi-area-sagana": { phone: "+254721368234", email: "kinuthiakimani@gmail.com", name: null, src: "land" },
  "land-for-sale-rumuruti-rumuruti": { phone: "+254721368234", email: "kinuthiakimani@gmail.com", name: null, src: "land" },
  "land-for-sale-makuyu-makuyu": { phone: "+254720432214", email: "nickmfalme@gmail.com", name: null, src: "land" },
  "land-for-sale-membley-estate-ruiru-membley-estate-ruiru": { phone: "+254720432214", email: "nickmfalme@gmail.com", name: null, src: "land" },
  "land-for-sale-sweetwaters-nanyuki-sweetwaters-nanyuki": { phone: "+254729203263", email: "vincentkibuthu@gmail.com", name: null, src: "land" },
  "land-for-sale-nanyuki-nanyuki": { phone: "+254729203263", email: "vincentkibuthu@gmail.com", name: null, src: "land" },
  "land-for-sale-kambirwa-muranga-kambirwa-muranga": { phone: "+254715608694", email: "evansgithinji@gmail.com", name: null, src: "land" },
  "land-for-sale-mirira-area-muranga-mirira-area-muranga": { phone: "+254715608694", email: "evansgithinji@gmail.com", name: null, src: "land" },
  "land-for-sale-kamiti-corner-ruiru-kamiti-corner-ruiru": { phone: "+254735184777", email: "faithgakii@gmail.com", name: null, src: "land" },
  "land-for-sale-mura-mura": { phone: "+254735184777", email: "faithgakii@gmail.com", name: null, src: "land" },
  "land-for-sale-masinga-masinga": { phone: "+254722589563", email: "victoriaslimited@gmail.com", name: null, src: "land" },
  "land-for-sale-ngarua-ngarua": { phone: "+254710217012", email: "duncandirangu@gmail.com", name: null, src: "land" },
  "land-for-sale-kieni-solio-kieni-solio": { phone: "+254710217012", email: "duncandirangu@gmail.com", name: null, src: "land" },
  "land-for-sale-nyeri-tetu-nyeri-tetu": { phone: "+254721820487", email: "peterchomba@gmail.com", name: null, src: "land" },
  "land-for-sale-mukurweini-mukurweini": { phone: "+254720174681", email: "agneskariuki@gmail.com", name: null, src: "land" },
  "land-for-sale-along-gatitu-maruguru-road-along-gatitu-maruguru-road": { phone: "+254720174681", email: "agneskariuki@gmail.com", name: null, src: "land" },
  "land-for-sale-utawala-utawala": { phone: "+254726602111", email: "puyaproperties@gmail.com", name: null, src: "land" },
  "land-for-sale-kiawara-kiawara": { phone: "+254720206590", email: "ruthmuthoni@gmail.com", name: null, src: "land" },
  "land-for-sale-nanyuki-nanyuki-2": { phone: "+254720206590", email: "ruthmuthoni@gmail.com", name: null, src: "land" },
  "land-for-sale-diani-diani": { phone: "+254723223823", email: "kenmulunda3@gmail.com", name: null, src: "land" },
  "land-for-sale-kitengela-kitengela": { phone: "+254723223823", email: "kenmulunda3@gmail.com", name: null, src: "land" },
  "land-for-sale-malindi-malindi": { phone: "+254719723797", email: "esthermumo@gmail.com", name: null, src: "land" },
  "land-for-sale-malindi-malindi-2": { phone: "+254719723797", email: "esthermumo@gmail.com", name: null, src: "land" },
  "land-for-sale-dakacha-malindi-dakacha-malindi": { phone: "+254704747959", email: "aspireacres@gmail.com", name: null, src: "land" },
  "land-for-sale-matuu-matuu": { phone: "+254704747959", email: "aspireacres@gmail.com", name: null, src: "land" },
  "land-for-sale-kanthuni-kanthuni": { phone: "+254711445654", email: "tomkitungu@gmail.com", name: null, src: "land" },
  "land-for-sale-makindu-makueni-makindu-makueni": { phone: "+254711445654", email: "tomkitungu@gmail.com", name: null, src: "land" },
  "land-for-sale-muranga-muranga": { phone: "+254707943378", email: "alicewandia@gmail.com", name: null, src: "land" },
  "land-for-sale-muranga-muranga-2": { phone: "+254707943378", email: "alicewandia@gmail.com", name: null, src: "land" },
  "land-for-sale-mombasa-mombasa": { phone: "+254702059826", email: "snganga549@gmail.com", name: null, src: "land" },
  "land-for-sale-kisumu-kisumu": { phone: "+254713361125", email: "vincentwaka@gmail.com", name: null, src: "land" },
  "house-for-sale-nairobi-nairobi": { phone: "+25470720310560", email: "reulkinyanjuikimani@gmail.com", name: null, src: "land" },
  "house-for-sale-mombasa-road-mombasa-road": { phone: "+25470720310560", email: "reulkinyanjuikimani@gmail.com", name: null, src: "land" },
  "land-for-sale-marina-marina": { phone: "+254700190190", email: "josephkabiru@gmail.com", name: null, src: "land" },
  "land-for-sale-nyeri-nanyuki-highway-nyeri-nanyuki-highway": { phone: "+254700190190", email: "josephkabiru@gmail.com", name: null, src: "land" },
  "house-for-sale-solio-village-4-laikipia-solio-village-4-laikipia": { phone: "+254723460437", email: "christinenjeru@gmail.com", name: null, src: "land" },
  "house-for-sale-malindi-malindi": { phone: "+254727111155", email: "pinlandslimited@gmail.com", name: null, src: "land" },
  "house-for-sale-matuu-matuu": { phone: "+254727111155", email: "pinlandslimited@gmail.com", name: null, src: "land" },
  "house-for-sale-kilimambogo-kilimambogo": { phone: "+254727111155", email: "pinlandslimited@gmail.com", name: null, src: "land" },
  "house-for-sale-juja-juja": { phone: "+254727111155", email: "pinlandslimited@gmail.com", name: null, src: "land" },
  "land-for-sale-nyeri-nyeri": { phone: "+254713733488", email: "janekariuki45@gmail.com", name: null, src: "land" },
  "land-for-sale-malindi-malindi-3": { phone: "+254796968103", email: "beatricemwendwa@gmail.com", name: null, src: "land" },
  "land-for-sale-matuu-matuu-2": { phone: "+254796968103", email: "beatricemwendwa@gmail.com", name: null, src: "land" },
  "land-for-sale-kitengela-reserve-kitengela-reserve": { phone: "+254722441928", email: "nguginyota2016@gmail.com", name: null, src: "land" },
  "house-for-sale-kisanju-kisanju": { phone: "+254722441928", email: "nguginyota2016@gmail.com", name: null, src: "land" },
  "house-for-sale-kitengela-kitengela": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: null, src: "land" },
  "land-for-sale-kitengela-kitengela-2": { phone: "+254722949801", email: "nmuriuki@gmail.com", name: null, src: "land" }
};

// src/lib/seo-suggest.ts
function stripHtml(raw) {
  return String(raw || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&#0?39;/g, "'").replace(/&quot;/gi, '"').replace(/\s{2,}/g, " ").trim();
}
function slugifyCat(s) {
  return s.toLowerCase().replace(/&/g, " and ").replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);
}
var FUNDI_HINTS = [
  "plumb",
  "electr",
  "carpent",
  "furniture",
  "wood",
  "cabinet",
  "paint",
  "decorat",
  "wallpaper",
  "mason",
  "tile",
  "brick",
  "repair",
  "fundi",
  "tailor",
  "barber",
  "salon",
  "mechanic"
];
function classifyCategory(raw) {
  const name = stripHtml(raw).replace(/\s{2,}/g, " ").trim();
  if (!name || name === "\u2014" || name === "\uFFFD") return null;
  const slug = slugifyCat(name) || "general";
  const lower = name.toLowerCase();
  return { name, slug, fundi: FUNDI_HINTS.some((h) => lower.includes(h)) };
}
function categoryLabelFromSeoTitle(seoTitle) {
  const m = String(seoTitle || "").match(/—\s*(.+?)\s+in\s+/i);
  const label = (m?.[1] || "").trim();
  return label || null;
}

// src/lib/permissions.ts
var PERMISSION_SECTIONS = {
  dashboard: { label: "Dashboard", readOnly: true },
  users: { label: "Users", readOnly: false },
  properties: { label: "Properties", readOnly: false },
  services: { label: "Services", readOnly: false },
  // Categories UI reuses the `services` key server-side (routes/admin/categories.ts).
  // Dedicated key reserved for a future split; do not enforce until routes migrate.
  categories: { label: "Service Categories", readOnly: false },
  agents: { label: "APL Representatives", readOnly: false },
  claims: { label: "Claims", readOnly: false },
  // Payouts UI reads GET /api/admin/claims?status=PAID, enforced via `claims`
  // (no dedicated payouts route). Key reserved for a future split.
  payouts: { label: "Payouts", readOnly: false },
  disputes: { label: "Disputes", readOnly: false },
  kyc: { label: "KYC Verification", readOnly: false },
  approvals: { label: "Approvals", readOnly: false },
  reports: { label: "Reports", readOnly: true },
  audit: { label: "Audit Log", readOnly: true },
  settings: { label: "Settings", readOnly: false },
  // Admin Accounts is server-gated to SUPER_ADMIN (routes/admin/admins.ts).
  // Key controls sidebar visibility only, never authorization.
  adminAccounts: { label: "Admin Accounts", readOnly: false },
  messages: { label: "Contact Messages", readOnly: false },
  reviews: { label: "Reviews", readOnly: false },
  issues: { label: "Issues Queue", readOnly: false }
};

// prisma/seed.ts
var prisma = new import_client.PrismaClient();
var HASH = import_bcryptjs.default.hashSync("Test@123", 12);
var ADMIN_HASH = import_bcryptjs.default.hashSync("Admin@123", 12);
function img(seed) {
  return `https://picsum.photos/seed/${seed}/800/600`;
}
var USERS = [
  { email: "john.kamau@example.com", phone: "+254711100001", firstName: "John", lastName: "Kamau", userType: "PROPERTY_OWNER" },
  { email: "mary.wanjiku@example.com", phone: "+254711100002", firstName: "Mary", lastName: "Wanjiku", userType: "AGENT", companyName: "Wanjiku Realty", category: "Real Estate Agent" },
  { email: "peter.ochieng@example.com", phone: "+254711100003", firstName: "Peter", lastName: "Ochieng", userType: "SERVICE_PROVIDER", companyName: "Ochieng Tech Solutions", category: "Service Provider", specialties: ["Plumbing", "Electrical"] },
  { email: "grace.akinyi@example.com", phone: "+254711100004", firstName: "Grace", lastName: "Akinyi", userType: "SERVICE_PROVIDER", companyName: "Akinyi Cleaners Ltd", category: "Service Provider", specialties: ["Cleaning", "Property Management"] },
  { email: "david.mwangi@example.com", phone: "+254711100005", firstName: "David", lastName: "Mwangi", userType: "AGENT", companyName: "Mwangi Properties", category: "Real Estate Agent" },
  { email: "sarah.chebet@example.com", phone: "+254711100006", firstName: "Sarah", lastName: "Chebet", userType: "SERVICE_PROVIDER", companyName: "Chebet Crafts", category: "Service Provider", specialties: ["Carpentry", "Painting", "Masonry"] },
  { email: "james.kiprop@example.com", phone: "+254711100007", firstName: "James", lastName: "Kiprop", userType: "SERVICE_PROVIDER", companyName: "Kiprop Security Services", category: "Service Provider", specialties: ["Security", "Landscaping"] },
  { email: "faith.nyambura@example.com", phone: "+254711100008", firstName: "Faith", lastName: "Nyambura", userType: "PROPERTY_OWNER" }
];
var PROPERTIES = [
  { title: "Modern 3-Bedroom House in Lavington", desc: "Stunning modern home in the heart of Lavington featuring an open-plan living area, gourmet kitchen with granite countertops, spacious master ensuite with walk-in closet, and a beautifully landscaped garden. The property has ample parking for two cars, servant quarters, and 24-hour security. Walking distance to Lavington Mall and several international schools.", price: 25e6, type: "HOUSE", purpose: "FOR_SALE", beds: 3, baths: 2, area: 180, city: "Nairobi", region: "Nairobi", address: "45 Lavington Road", features: ["Ensuite master bedroom", "Granite countertops", "Landscaped garden", "Parking for 2 cars", "24hr security", "Servant quarters", "Tiled floors", "Water tank"], ownerEmail: "john.kamau@example.com", imgBase: "house-lavington", pricePeriod: "TOTAL" },
  { title: "Spacious 4-Bedroom Home in Karen", desc: "A beautiful family home set on a half-acre plot in prestigious Karen. Features include a large living room with fireplace, modern kitchen, four generous bedrooms with the master ensuite, and a expansive garden perfect for children. The property has a borehole, solar water heating, and electric fence.", price: 18e4, type: "HOUSE", purpose: "FOR_RENT_LONG_TERM", beds: 4, baths: 3, area: 220, city: "Nairobi", region: "Nairobi", address: "123 Karen Road", features: ["Fireplace", "Borehole", "Solar water heating", "Electric fence", "Large garden", "Staff quarters", "Double garage", "CCTV"], ownerEmail: "mary.wanjiku@example.com", imgBase: "house-karen", pricePeriod: "PER_MONTH" },
  { title: "Elegant 5-Bedroom House in Runda", desc: "Executive home in the exclusive Runda estate offering unmatched luxury. This 5-bedroom property features a modern open-plan design, state-of-the-art kitchen, home theatre, wine cellar, swimming pool, and manicured tropical garden. Perfect for discerning families or corporate rentals.", price: 45e3, type: "HOUSE", purpose: "FOR_RENT_SHORT_TERM", beds: 5, baths: 4, area: 350, city: "Nairobi", region: "Nairobi", address: "78 Runda Close", features: ["Swimming pool", "Home theatre", "Wine cellar", "Manicured garden", "Smart home system", "Backup generator", "Staff quarters", "Electric gate"], ownerEmail: "david.mwangi@example.com", imgBase: "house-runda", pricePeriod: "PER_NIGHT" },
  { title: "Luxury 2-Bedroom Apartment in Westlands", desc: "Premium apartment in a high-rise building with panoramic city views. Open-plan living with floor-to-ceiling windows, modern kitchen with built-in appliances, master ensuite, and a private balcony. Building amenities include gym, pool, and 24-hour concierge.", price: 14e6, type: "APARTMENT", purpose: "FOR_SALE", beds: 2, baths: 2, area: 95, city: "Nairobi", region: "Nairobi", address: "12 Westlands Avenue", features: ["City views", "Built-in appliances", "Private balcony", "Gym access", "Swimming pool", "24hr concierge", "Underground parking", "Backup generator"], ownerEmail: "john.kamau@example.com", imgBase: "apt-westlands", pricePeriod: "TOTAL" },
  { title: "Cozy Studio Apartment in Kilimani", desc: "Well-furnished studio apartment perfect for young professionals. Features a combined living/sleeping area, kitchenette, modern bathroom, and access to rooftop terrace with BBQ area. Ideally located near Yaya Centre with easy access to matatus and restaurants.", price: 35e3, type: "APARTMENT", purpose: "FOR_RENT_LONG_TERM", beds: 0, baths: 1, area: 35, city: "Nairobi", region: "Nairobi", address: "56 Kilimani Road", features: ["Furnished", "Kitchenette", "Rooftop terrace", "BBQ area", "Near Yaya Centre", "Water included", "WiFi ready", "Security lights"], ownerEmail: "mary.wanjiku@example.com", imgBase: "apt-kilimani", pricePeriod: "PER_MONTH" },
  { title: "Furnished 1-Bedroom Apartment in Kileleshwa", desc: "Charming fully-furnished apartment in a quiet Kileleshwa compound. Open-plan living with modern finishes, fully equipped kitchen, spacious bedroom with built-in wardrobes, and a balcony overlooking the courtyard. Ideal for expats or professionals.", price: 12e3, type: "APARTMENT", purpose: "FOR_RENT_SHORT_TERM", beds: 1, baths: 1, area: 50, city: "Nairobi", region: "Nairobi", address: "8 Kileleshwa Lane", features: ["Fully furnished", "Equipped kitchen", "Built-in wardrobes", "Courtyard view", "Parking", "Hot water", "WiFi", "Weekly cleaning"], ownerEmail: "david.mwangi@example.com", imgBase: "apt-kileleshwa", pricePeriod: "PER_NIGHT" },
  { title: "Prime Development Land in Tatu City", desc: "Rare opportunity to own a prime plot in the rapidly developing Tatu City special economic zone. Ready for immediate development with water and electricity connections at the boundary. Ideal for residential or mixed-use development. Tatu City offers world-class infrastructure including roads, water, and fibre optic connectivity.", price: 85e5, type: "LAND", purpose: "FOR_SALE", beds: 0, baths: 0, area: 400, city: "Kiambu", region: "Kiambu", address: "Tatu City, Block D", features: ["Water connection", "Electricity at boundary", "Road access", "Fibre optic ready", "Fenced", "Surveyed", "Title deed ready", "Mixed-use zoning"], ownerEmail: "john.kamau@example.com", imgBase: "land-tatu", pricePeriod: "TOTAL" },
  { title: "Agricultural Land in Athi River", desc: "8-acre parcel of agricultural land ideal for farming or agri-business. The land is currently under light cultivation and has a seasonal stream running through it. Suitable for horticulture, dairy farming, or as an investment with good appreciation potential given the proximity to Nairobi.", price: 6e6, type: "LAND", purpose: "FOR_SALE", beds: 0, baths: 0, area: 32e3, city: "Athi River", region: "Machakos", address: "Athi River, Plot 45", features: ["Seasonal stream", "Fertile soil", "Road access", "Near tarmac", "Fenced", "Title deed", "Electricity nearby", "Water borehole potential"], ownerEmail: "mary.wanjiku@example.com", imgBase: "land-athiriver", pricePeriod: "TOTAL" },
  { title: "Retail Space in Nairobi CBD", desc: "Prime commercial space on the ground floor of a high-traffic building in Nairobi's central business district. Large open-plan layout with street-facing windows, mezzanine level, and storage room. Previously used as a restaurant. High foot traffic area near major banks and hotels.", price: 35e4, type: "COMMERCIAL", purpose: "FOR_RENT_LONG_TERM", beds: 0, baths: 2, area: 150, city: "Nairobi", region: "Nairobi", address: "Moi Avenue, Ambassador Building", features: ["Street frontage", "Mezzanine level", "Storage room", "Customer toilet", "Staff toilet", "Alarm system", "Roller shutters", "Signage space"], ownerEmail: "david.mwangi@example.com", imgBase: "commercial-cbd", pricePeriod: "PER_MONTH" }
];
var CATEGORIES = [
  { name: "Plumbing", slug: "plumbing", desc: "Professional plumbing services for repairs, installations, and maintenance", type: "FUNDI" },
  { name: "Electrical", slug: "electrical", desc: "Electrical wiring, repairs, and installation services", type: "FUNDI" },
  { name: "Carpentry", slug: "carpentry", desc: "Custom furniture, cabinetry, and woodwork solutions", type: "FUNDI" },
  { name: "Painting & Decorating", slug: "painting", desc: "Interior and exterior painting, wallpapering, and decorative finishes", type: "FUNDI" },
  { name: "Masonry & Tiling", slug: "masonry", desc: "Bricklaying, stonework, tiling, and concrete works", type: "FUNDI" },
  { name: "Cleaning Services", slug: "cleaning", desc: "Residential and commercial cleaning, deep cleaning, and janitorial services", type: "SERVICE_PROVIDER" },
  { name: "Security Services", slug: "security", desc: "24/7 security guard services, CCTV installation, and alarm systems", type: "SERVICE_PROVIDER" },
  { name: "Property Management", slug: "property-management", desc: "Full property management including tenant sourcing, rent collection, and maintenance", type: "SERVICE_PROVIDER" },
  { name: "Landscaping & Gardening", slug: "landscaping", desc: "Garden design, lawn maintenance, tree trimming, and outdoor renovations", type: "SERVICE_PROVIDER" }
];
var SERVICES = [
  { title: "Expert Plumbing Services - Repairs & Installation", desc: "Licensed plumber with over 10 years of experience. Specializing in burst pipe repairs, water heater installation, drainage unblocking, bathroom renovations, and general plumbing maintenance. Fast response time, quality workmanship, and all work guaranteed. Serving Nairobi and surrounding areas.", price: 3500, city: "Nairobi", region: "Nairobi", location: "Various locations across Nairobi", categorySlug: "plumbing", ownerEmail: "peter.ochieng@example.com", imgBase: "service-plumbing", pricePeriod: "TOTAL" },
  { title: "Professional Electrical Services - Wiring & Repairs", desc: "Qualified electrician offering comprehensive electrical services including house wiring, fault diagnosis, switchboard upgrades, lighting installation, and safety inspections. Fully insured with valid KPLC certification. Emergency call-outs available 24/7.", price: 4e3, city: "Nairobi", region: "Nairobi", location: "Nairobi metro area", categorySlug: "electrical", ownerEmail: "peter.ochieng@example.com", imgBase: "service-electrical", pricePeriod: "TOTAL" },
  { title: "Custom Carpentry & Woodwork Solutions", desc: "Skilled carpenter specializing in custom furniture design and construction. Services include kitchen cabinets, wardrobes, bookshelves, bed frames, dining tables, and office furniture. Use of premium hardwoods and modern finishes. Free on-site consultation and measurement.", price: 5e3, city: "Nairobi", region: "Nairobi", location: "Nairobi, Kiambu, Machakos", categorySlug: "carpentry", ownerEmail: "sarah.chebet@example.com", imgBase: "service-carpentry", pricePeriod: "TOTAL" },
  { title: "Quality Painting & Decorating Services", desc: "Experienced painting team delivering flawless finishes for residential and commercial properties. Services include interior/exterior painting, texture coating, wallpaper installation, and decorative finishes. We use premium paints and proper surface preparation for lasting results.", price: 2500, city: "Nairobi", region: "Nairobi", location: "Nairobi county", categorySlug: "painting", ownerEmail: "sarah.chebet@example.com", imgBase: "service-painting", pricePeriod: "TOTAL" },
  { title: "Professional Masonry & Tiling Works", desc: "Master mason with 15 years of experience in bricklaying, stone cladding, concrete works, and ceramic/porcelain tiling. Specializing in shower rooms, kitchen backsplashes, floor tiling, retaining walls, and decorative stone features. Quality finishes guaranteed.", price: 3e3, city: "Nairobi", region: "Nairobi", location: "Nairobi and environs", categorySlug: "masonry", ownerEmail: "sarah.chebet@example.com", imgBase: "service-masonry", pricePeriod: "TOTAL" },
  { title: "Comprehensive House Cleaning Services", desc: "Professional cleaning team offering deep cleaning, regular housekeeping, office cleaning, move-in/move-out cleaning, and carpet steam cleaning. Eco-friendly products used. All staff are vetted, trained, and insured. Weekly, bi-weekly, or one-off services available.", price: 1500, city: "Nairobi", region: "Nairobi", location: "Nairobi residential areas", categorySlug: "cleaning", ownerEmail: "grace.akinyi@example.com", imgBase: "service-cleaning", pricePeriod: "TOTAL" },
  { title: "24/7 Security Guard Services", desc: "Reliable security company providing trained guard services for residential estates, commercial buildings, and construction sites. Guards undergo thorough background checks and training. Services include access control, patrol, monitoring, and emergency response. Armed and unarmed options available.", price: 45e3, city: "Nairobi", region: "Nairobi", location: "Nairobi metropolitan region", categorySlug: "security", ownerEmail: "james.kiprop@example.com", imgBase: "service-security", pricePeriod: "PER_MONTH" },
  { title: "Full Property Management Solutions", desc: "End-to-end property management services for landlords and investors. We handle tenant sourcing and vetting, rent collection, maintenance coordination, legal compliance, and regular property inspections. Monthly statements and online portal access. Maximize your rental income with professional management.", price: 1e4, city: "Nairobi", region: "Nairobi", location: "Nairobi", categorySlug: "property-management", ownerEmail: "grace.akinyi@example.com", imgBase: "service-property-mgmt", pricePeriod: "PER_MONTH" },
  { title: "Professional Landscaping & Garden Design", desc: "Creative landscaping company transforming outdoor spaces into beautiful, functional environments. Services include garden design, lawn installation and maintenance, hedge trimming, tree pruning, flower bed planting, irrigation systems, and outdoor lighting. Residential and commercial projects welcome.", price: 8e3, city: "Nairobi", region: "Nairobi", location: "Nairobi", categorySlug: "landscaping", ownerEmail: "james.kiprop@example.com", imgBase: "service-landscaping", pricePeriod: "TOTAL" }
];
async function main() {
  console.log("=== Seeding All Property Link ===");
  console.log("\n[1/7] Admin accounts...");
  const fullPerms = {};
  for (const s of Object.keys(PERMISSION_SECTIONS)) {
    fullPerms[s] = { read: true, write: true };
  }
  await prisma.admin.upsert({
    where: { email: "admin@allpropertylink.com" },
    update: { fullName: "Admin User", role: "ADMIN", permissions: fullPerms },
    create: { email: "admin@allpropertylink.com", passwordHash: ADMIN_HASH, fullName: "Admin User", role: "ADMIN", permissions: fullPerms }
  });
  await prisma.admin.upsert({
    where: { email: "allpropertylink1@gmail.com" },
    update: { fullName: "All Property Link Super Admin", role: "SUPER_ADMIN", permissions: fullPerms },
    create: { email: "allpropertylink1@gmail.com", passwordHash: ADMIN_HASH, fullName: "All Property Link Super Admin", role: "SUPER_ADMIN", permissions: fullPerms }
  });
  const admins = await prisma.admin.findMany({ select: { id: true } });
  const adminId = admins[0]?.id || "";
  console.log(`  2 admins ready (using admin ID: ${adminId.slice(0, 8)}...)`);
  console.log("\n[2/7] Service categories...");
  for (const cat of CATEGORIES) {
    await prisma.serviceCategory.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, description: cat.desc, type: cat.type },
      create: { name: cat.name, slug: cat.slug, description: cat.desc, type: cat.type }
    });
  }
  console.log(`  ${CATEGORIES.length} categories created`);
  console.log("\n[2b/7] Access-matrix backfill...");
  const linkedFlag = await prisma.user.updateMany({
    where: { aplAgentId: { not: null }, isAgent: false },
    data: { isAgent: true }
  });
  console.log(`  isAgent backfill: ${linkedFlag.count} linked users updated`);
  const multiCandidates = await prisma.user.findMany({
    where: { deletedAt: null },
    select: { id: true, email: true, userTypes: true, primaryUserType: true }
  });
  let singleFixed = 0;
  const comboCounts = {};
  for (const u of multiCandidates) {
    const types = u.userTypes ?? [];
    if (types.length > 1) {
      const keep = u.primaryUserType && types.includes(u.primaryUserType) ? u.primaryUserType : types[0];
      comboCounts[types.slice().sort().join("+")] = (comboCounts[types.slice().sort().join("+")] || 0) + 1;
      await prisma.user.update({
        where: { id: u.id },
        data: { userTypes: [keep], primaryUserType: keep }
      });
      singleFixed++;
    }
  }
  console.log(`  single-type resolution: ${singleFixed} users fixed ${JSON.stringify(comboCounts)}`);
  console.log("\n[2c/7] Phase 1 migration corrections...");
  const canon9 = (p) => String(p || "").replace(/\D/g, "").slice(-9);
  const repFixes = [
    { code: "APL-LUC-006-08/26", email: "mubealucy1735@gmail.com" },
    { code: "APL-FAI-002-08/26", phone: "+254114266003" }
  ];
  for (const f of repFixes) {
    const rep = await prisma.aplAgent.findUnique({ where: { agentCode: f.code } });
    if (!rep) {
      console.log(`  rep ${f.code} not present \u2014 skipping`);
      continue;
    }
    const data = {};
    if (f.email && rep.email !== f.email) {
      const clash = await prisma.aplAgent.findUnique({ where: { email: f.email } });
      if (!clash) data.email = f.email;
      else console.log(`  rep ${f.code}: target email taken \u2014 skipping email fix`);
    }
    if (f.phone && rep.phone !== f.phone) data.phone = f.phone;
    if (Object.keys(data).length) {
      await prisma.aplAgent.update({ where: { id: rep.id }, data });
      console.log(`  rep ${f.code} corrected: ${Object.keys(data).join(",")}`);
      const linked2 = await prisma.user.findFirst({ where: { aplAgentId: rep.id } });
      if (linked2 && data.email && linked2.email !== data.email) {
        const userClash = await prisma.user.findFirst({ where: { email: data.email, deletedAt: null } });
        if (!userClash) await prisma.user.update({ where: { id: linked2.id }, data: { email: data.email } });
      }
    }
  }
  await prisma.aplAgent.upsert({
    where: { agentCode: "APL-FAI-012-09/26" },
    update: {},
    create: { fullName: "Faith Mwangi", email: "wangechifaithofficial@gmail.com", phone: "+254769688033", agentCode: "APL-FAI-012-09/26", passwordHash: HASH, mustChangePassword: true, status: "ACTIVE" }
  });
  for (const code of ["APL-MAR-007-08/26", "APL-TAB-009-08/26"]) {
    const rep = await prisma.aplAgent.findUnique({ where: { agentCode: code } });
    if (rep && rep.status !== "INACTIVE") {
      await prisma.aplAgent.update({ where: { id: rep.id }, data: { status: "INACTIVE", suspendedReason: "Departed \u2014 users/listings moved to Unassigned (Phase 1, 2026-09-23)" } });
      console.log(`  rep ${code} set INACTIVE`);
    }
  }
  const inactiveIds = (await prisma.aplAgent.findMany({ where: { status: "INACTIVE" }, select: { id: true } })).map((r) => r.id);
  if (inactiveIds.length) {
    const un = await prisma.user.updateMany({ where: { aplAgentId: { in: inactiveIds } }, data: { aplAgentId: null, referredByAgentCode: null } });
    console.log(`  unassigned ${un.count} users from departed reps`);
  }
  const activeReps = await prisma.aplAgent.findMany({ where: { status: "ACTIVE" } });
  const liveUsers = await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, phone: true, aplAgentId: true } });
  let homed = 0;
  for (const rep of activeReps) {
    const key = canon9(rep.phone);
    if (!key) continue;
    for (const u of liveUsers) {
      if (u.phone && canon9(u.phone) === key && u.aplAgentId !== rep.id) {
        await prisma.user.update({ where: { id: u.id }, data: { aplAgentId: rep.id, referredByAgentCode: rep.agentCode, isAgent: true } });
        homed++;
      }
    }
  }
  console.log(`  rep self-accounts homed: ${homed}`);
  const emailCands = await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, email: true } });
  let blanked = 0;
  for (const u of emailCands) {
    const e = u.email || "";
    const fake = e.startsWith("migrated_") || e.startsWith("owner_") || e.endsWith(".local") || e === "admin@example.com" || e !== "" && !e.includes("@");
    if (fake) {
      await prisma.user.update({ where: { id: u.id }, data: { email: null } });
      blanked++;
    }
  }
  console.log(`  blanked ${blanked} fake emails`);
  const phase1Done = await prisma.transferMarker.findUnique({ where: { id: "phase1-2026-09-23" } });
  if (!phase1Done) {
    const cutoff = /* @__PURE__ */ new Date("2026-08-01T00:00:00Z");
    const back = await prisma.user.updateMany({
      where: {
        mustChangePassword: false,
        passwordHash: { not: null },
        OR: [{ email: null }, { aplAgentId: { not: null } }, { createdAt: { lt: cutoff } }]
      },
      data: { mustChangePassword: true }
    });
    console.log(`  mustChangePassword backfill: ${back.count} users flagged`);
    await prisma.transferMarker.create({ data: { id: "phase1-2026-09-23" } });
  } else {
    console.log("  mustChangePassword backfill already done \u2014 skipping");
  }
  console.log("\n[2d/7] Phase 3 title/category restoration...");
  const liveProps = await prisma.property.findMany({ select: { id: true, slug: true, title: true, description: true } });
  let titlesRestored = 0, titlesSkipped = 0, titlesUnknown = 0;
  for (const p of liveProps) {
    const m = TITLE_RESTORE[p.slug];
    if (!m) {
      titlesUnknown++;
      continue;
    }
    if (p.title !== m.generatedTitle || p.description !== m.generatedDescription) {
      titlesSkipped++;
      continue;
    }
    await prisma.property.update({
      where: { id: p.id },
      data: { title: m.title, ...m.description !== null ? { description: m.description } : {} }
    });
    titlesRestored++;
  }
  console.log(`  titles restored: ${titlesRestored} | edited-live skipped: ${titlesSkipped} | unknown slug: ${titlesUnknown}`);
  const catCache = /* @__PURE__ */ new Map();
  const getCatId = async (label, fundi) => {
    const slug = slugifyCat(label);
    const hit = catCache.get(slug);
    if (hit) return hit;
    const found = await prisma.serviceCategory.findUnique({ where: { slug } });
    if (found) {
      catCache.set(slug, found.id);
      return found.id;
    }
    const created = await prisma.serviceCategory.create({
      data: { name: label, slug, description: `${label} services`, type: fundi ? "FUNDI" : "SERVICE_PROVIDER" }
    });
    catCache.set(slug, created.id);
    return created.id;
  };
  const liveSvcs = await prisma.serviceListing.findMany({ select: { id: true, title: true, categoryId: true } });
  let remapped = 0, catCreated = 0, catSkipped = 0;
  const beforeCats = await prisma.serviceCategory.count();
  for (const s of liveSvcs) {
    const label = categoryLabelFromSeoTitle(s.title);
    if (!label) {
      catSkipped++;
      continue;
    }
    const c = classifyCategory(label);
    if (!c) {
      catSkipped++;
      continue;
    }
    const id = await getCatId(c.name, c.fundi);
    if (id !== s.categoryId) {
      await prisma.serviceListing.update({ where: { id: s.id }, data: { categoryId: id } });
      remapped++;
    }
  }
  catCreated = await prisma.serviceCategory.count() - beforeCats;
  console.log(`  services remapped: ${remapped} | categories created: ${catCreated} | no-pattern skipped: ${catSkipped}`);
  const cleanPart = (s) => {
    const t = s.replace(/�/g, "").replace(/[•·|]/g, " ").replace(/\s{2,}/g, " ").trim();
    return t || null;
  };
  const cleanAddress = (address, city) => {
    if (!/[�•·|]/.test(address) && !/[�•·|]/.test(city)) {
      const parts2 = address.split(",").map((p) => p.trim()).filter(Boolean);
      const seen2 = /* @__PURE__ */ new Set();
      const deduped2 = [];
      for (const p of parts2) {
        const k = p.toLowerCase();
        if (seen2.has(k)) continue;
        seen2.add(k);
        deduped2.push(p);
      }
      if (deduped2.length === parts2.length) return null;
      return { address: deduped2.join(", ") || address, city };
    }
    const parts = address.split(",").map((p) => cleanPart(p)).filter((p) => !!p);
    const seen = /* @__PURE__ */ new Set();
    const deduped = [];
    for (const p of parts) {
      const k = p.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      deduped.push(p);
    }
    const cleanCity = cleanPart(city) || city;
    return { address: deduped.join(", ") || "Kenya", city: cleanCity };
  };
  const liveAddrs = await prisma.property.findMany({ select: { id: true, address: true, city: true } });
  let addrsFixed = 0;
  for (const p of liveAddrs) {
    const fixed = cleanAddress(p.address, p.city);
    if (fixed && (fixed.address !== p.address || fixed.city !== p.city)) {
      await prisma.property.update({ where: { id: p.id }, data: { address: fixed.address, city: fixed.city } });
      addrsFixed++;
    }
  }
  console.log(`  addresses cleaned: ${addrsFixed} of ${liveAddrs.length}`);
  console.log("\n[2f/7] Phase 5b orphan homing...");
  const orphans = await prisma.property.findMany({ where: { agentId: null, deletedAt: null }, select: { id: true, slug: true } });
  let linked = 0, ghosts = 0, unknownAgent = 0;
  for (const p of orphans) {
    const agent = ORPHAN_AGENTS[p.slug];
    if (!agent || !agent.phone && !agent.email) {
      unknownAgent++;
      continue;
    }
    const key = canon9(agent.phone);
    let ownerId = null;
    if (key) {
      const byPhone = await prisma.user.findFirst({ where: { phone: agent.phone, deletedAt: null }, select: { id: true } }) || (await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, phone: true } })).find((u) => u.phone && canon9(u.phone) === key);
      ownerId = byPhone?.id || null;
    }
    if (!ownerId && agent.email) {
      const byEmail = await prisma.user.findFirst({ where: { email: agent.email.toLowerCase(), deletedAt: null }, select: { id: true } });
      ownerId = byEmail?.id || null;
    }
    if (!ownerId) {
      const email = (agent.email || "").toLowerCase() || null;
      if (email) {
        const clash = await prisma.user.findFirst({ where: { email, deletedAt: null }, select: { id: true } });
        if (clash) {
          unknownAgent++;
          continue;
        }
      }
      const parts = String(agent.name || "Listing Owner").trim().split(/\s+/);
      const ghost = await prisma.user.create({
        data: {
          email,
          passwordHash: HASH,
          mustChangePassword: true,
          firstName: parts[0] || "Listing",
          lastName: parts.slice(1).join(" ") || "Owner",
          role: "AGENT",
          phone: agent.phone,
          phoneVerified: !!agent.phone,
          userTypes: ["AGENT"],
          companyName: agent.name || null,
          accountStatus: "ACTIVE",
          kycStatus: "NONE",
          onboardingComplete: true,
          aplAgentId: null,
          referredByAgentCode: null
        }
      });
      ownerId = ghost.id;
      ghosts++;
    }
    if (ownerId) {
      await prisma.property.update({ where: { id: p.id }, data: { agentId: ownerId } });
      linked++;
    }
  }
  console.log(`  orphans homed: ${linked} linked (incl. ${ghosts} new flagged ghosts) | no agent info: ${unknownAgent} of ${orphans.length}`);
  const LAND_AGES = [
    ["1/8 acre kiawara plot for sale", "2026-07-11 19:40:26"],
    ["1/8 acre plot for sale,nanyuki", "2026-07-11 19:34:35"],
    ["50*100 plots for sale,diani", "2026-07-07 18:17:13"],
    ["50*100 prime plots for sale, kitengela", "2026-07-07 18:05:15"],
    ["kakoneni acres for sale, malindi", "2026-07-07 11:28:54"],
    ["50*100 beach plot,ocean view, malindi", "2026-07-07 11:20:25"],
    ["land for sale in dakacha,malindi", "2026-07-05 19:50:11"],
    ["1/8 acre for sale,kivandini,matuu", "2026-07-05 19:39:28"],
    ["1 acre for sale,kanthuni,makueni", "2026-07-05 17:51:24"],
    ["1 acre for sale,makindu, makueni", "2026-07-05 17:41:35"],
    ["muranga/mirira area,1/8 acre for sale", "2026-07-03 14:27:28"],
    ["1/8 acre land for sale,muranga", "2026-07-03 14:21:06"],
    ["greenwood, nyali, 2.7 acres", "2026-07-02 12:45:28"],
    ["lakeview land for sale,paga beach,kisumu", "2026-07-02 07:21:00"],
    ["joska", "2026-07-01 07:36:22"],
    ["lukenya girls high school area", "2026-07-01 07:34:59"],
    ["1/8 acre, laikipia plot for sale, nyeri-nanyuki highway.", "2026-06-27 18:17:43"],
    ["1/8 acre,chaka,nyeri-nanyuki highway", "2026-06-27 12:58:48"],
    ["solio village,nyeri-nyahururu highway", "2026-06-24 12:58:48"],
    ["airport view garden", "2026-06-22 10:01:39"],
    ["shiloh garden", "2026-06-22 09:22:14"],
    ["tulivu garden phase 5", "2026-06-22 09:20:07"],
    ["bliss garden phase 8", "2026-06-22 09:16:54"],
    ["land half acre", "2026-06-20 17:51:37"],
    ["prime land,in acres, in malindi", "2026-06-19 07:08:41"],
    ["50 by 100 prime plots,matuu", "2026-06-16 10:53:43"],
    ["land", "2026-04-21 06:29:01"],
    ["title", "2026-04-20 08:25:32"],
    ["muigai estate, kitengela", "2026-04-05 12:32:37"],
    ["plot at muigai estate", "2026-04-05 11:46:58"]
  ];
  const normTitle = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const landRows = await prisma.property.findMany({ where: { propertyType: "LAND", deletedAt: null }, select: { id: true, title: true, createdAt: true } });
  const ageByTitle = new Map(LAND_AGES);
  let agesFixed = 0, agesUnknown = 0;
  for (const p of landRows) {
    const old = ageByTitle.get(normTitle(p.title));
    if (!old) {
      agesUnknown++;
      continue;
    }
    const oldDate = /* @__PURE__ */ new Date(old.replace(" ", "T") + "Z");
    if (Number.isNaN(oldDate.getTime()) || p.createdAt <= oldDate) continue;
    await prisma.property.update({ where: { id: p.id }, data: { createdAt: oldDate } });
    agesFixed++;
  }
  console.log(`  land ages restored: ${agesFixed} | unmatched titles: ${agesUnknown} of ${landRows.length}`);
  const LAND_SIZES = [
    ["greenwood, nyali, 2.7 acres", 2.7, "ACRE"],
    ["joska", 50.1, "ACRE"],
    ["lukenya girls high school area", 40.8, "ACRE"],
    ["1/8 acre,chaka,nyeri-nanyuki highway", 19, "ACRE"],
    ["solio village,nyeri-nyahururu highway", 19, "ACRE"],
    ["airport view garden", 0.11, "ACRE"],
    ["shiloh garden", 0.11, "ACRE"],
    ["tulivu garden phase 5", 0.11, "ACRE"],
    ["bliss garden phase 8", 0.11, "ACRE"],
    ["land half acre", 0.23, "ACRE"],
    ["land", 10, "ACRE"],
    ["title", 10, "ACRE"],
    ["muigai estate, kitengela", 0.5, "ACRE"],
    ["plot at muigai estate", 0.04, "ACRE"],
    ["1/8 acre kiawara plot for sale", 0.125, "ACRE"],
    ["1/8 acre plot for sale,nanyuki", 0.125, "ACRE"],
    ["50*100 plots for sale,diani", null, "SQM"],
    ["50*100 prime plots for sale, kitengela", null, "ACRE"],
    ["kakoneni acres for sale, malindi", null, "ACRE"],
    ["50*100 beach plot,ocean view, malindi", null, "SQM"],
    ["land for sale in dakacha,malindi", null, "ACRE"]
  ];
  const sizeByTitle = /* @__PURE__ */ new Map();
  for (const [t, s, u] of LAND_SIZES) sizeByTitle.set(t, [s, u]);
  const landSizeRows = await prisma.property.findMany({
    where: { propertyType: "LAND", deletedAt: null, plotSize: null },
    select: { id: true, title: true }
  });
  let sizesFixed = 0, sizesUnknown = 0;
  for (const p of landSizeRows) {
    const hit = sizeByTitle.get(normTitle(p.title));
    if (!hit || hit[0] === null) {
      sizesUnknown++;
      continue;
    }
    await prisma.property.update({
      where: { id: p.id },
      data: { plotSize: hit[0], plotSizeUnit: hit[1] }
    });
    sizesFixed++;
  }
  console.log(`  plot sizes restored: ${sizesFixed} | no explicit size: ${sizesUnknown} of ${landSizeRows.length}`);
  const stripTags = (s) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s{2,}/g, " ").trim();
  const plausibleName = (s) => {
    if (!s || s.length > 80) return false;
    if (!/[a-zA-Z]{2,}/.test(s)) return false;
    if (/https?:|\.jpg|\.png|Cover|apl-|uploads\//i.test(s)) return false;
    return true;
  };
  const htmlUsers = await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, companyName: true, contactPerson: true } });
  let htmlFixed = 0, htmlNulled = 0;
  for (const u of htmlUsers) {
    const data = {};
    for (const field of ["companyName", "contactPerson"]) {
      const v = u[field];
      if (typeof v === "string" && v.includes("<") && v.includes(">")) {
        const clean = stripTags(v);
        data[field] = plausibleName(clean) ? clean : null;
      }
    }
    if (Object.keys(data).length) {
      await prisma.user.update({ where: { id: u.id }, data });
      if (Object.values(data).every((v) => v === null)) htmlNulled++;
      else htmlFixed++;
    }
  }
  console.log(`  html names repaired: ${htmlFixed} kept-text | ${htmlNulled} nulled`);
  const isFreshDb = await prisma.user.count() === 0 && await prisma.aplAgent.count() === 0;
  if (!isFreshDb) {
    console.log("\n[3-7/7] Database already has users/reps \u2014 skipping demo data (production-safe).");
  } else {
    console.log("\n[3/7] APL Representatives...");
    const rep1 = await prisma.aplAgent.upsert({
      where: { email: "joseph.mutua@apl.co.ke" },
      update: {},
      create: { fullName: "Joseph Mutua", email: "joseph.mutua@apl.co.ke", phone: "+254722100001", agentCode: "APL-REP-001", passwordHash: HASH, mustChangePassword: false, status: "ACTIVE" }
    });
    const rep2 = await prisma.aplAgent.upsert({
      where: { email: "alice.njeri@apl.co.ke" },
      update: {},
      create: { fullName: "Alice Njeri", email: "alice.njeri@apl.co.ke", phone: "+254722100002", agentCode: "APL-REP-002", passwordHash: HASH, mustChangePassword: false, status: "ACTIVE" }
    });
    console.log(`  ${rep1.fullName} (${rep1.agentCode}), ${rep2.fullName} (${rep2.agentCode})`);
    console.log("\n[4/7] Test users...");
    const createdUsers = {};
    for (const u of USERS) {
      const isFundi = u.userType === "FUNDI";
      const isService = u.userType === "SERVICE_PROVIDER";
      const userTypes = [u.userType];
      if (u.userType === "PROPERTY_OWNER") userTypes.push("AGENT");
      const baseData = {
        phone: u.phone,
        passwordHash: HASH,
        firstName: u.firstName,
        lastName: u.lastName,
        role: isFundi || isService ? "APPLICANT" : "AGENT",
        userTypes,
        phoneVerified: true,
        kycStatus: "VERIFIED",
        accountStatus: "ACTIVE",
        isAgent: !isFundi && !isService,
        companyName: u.companyName,
        category: u.category,
        specialties: u.specialties || [],
        approvedAt: /* @__PURE__ */ new Date(),
        approvedBy: adminId,
        onboardingComplete: true
      };
      let user = await prisma.user.findFirst({ where: { email: u.email, deletedAt: null } });
      if (!user) {
        const existing = await prisma.user.findFirst({ where: { email: u.email } });
        if (existing) {
          user = await prisma.user.update({
            where: { id: existing.id },
            data: { ...baseData, deletedAt: null, email: u.email }
          });
        } else {
          user = await prisma.user.create({
            data: { ...baseData, email: u.email }
          });
        }
      } else {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { phoneVerified: true, userTypes, kycStatus: "VERIFIED", accountStatus: "ACTIVE" }
        });
      }
      createdUsers[u.email] = user.id;
      let aplAgentId = null;
      if (u.email === "john.kamau@example.com" || u.email === "mary.wanjiku@example.com") {
        aplAgentId = rep1.id;
      } else if (u.email === "peter.ochieng@example.com" || u.email === "grace.akinyi@example.com") {
        aplAgentId = rep2.id;
      }
      if (aplAgentId) {
        await prisma.user.update({ where: { id: user.id }, data: { aplAgentId, referredByAgentCode: aplAgentId === rep1.id ? rep1.agentCode : rep2.agentCode } });
      }
    }
    console.log(`  ${USERS.length} users created`);
    console.log("\n[5/7] KYC documents...");
    const now = /* @__PURE__ */ new Date();
    for (const u of USERS) {
      const userId = createdUsers[u.email];
      const existingKyc = await prisma.kycDocument.findFirst({ where: { userId, status: "VERIFIED" } });
      if (!existingKyc) {
        await prisma.kycDocument.create({
          data: {
            userId,
            documentType: "NATIONAL_ID",
            documentNumber: `${Math.floor(1e7 + Math.random() * 9e7)}`,
            frontImage: img(`kyc-front-${u.firstName.toLowerCase()}`),
            backImage: img(`kyc-back-${u.firstName.toLowerCase()}`),
            bioData: { firstName: u.firstName, lastName: u.lastName, phone: u.phone, email: u.email },
            status: "VERIFIED",
            verifiedAt: now,
            verifiedBy: adminId
          }
        });
      }
    }
    console.log(`  KYC verified for ${USERS.length} users`);
    console.log("\n[6/7] Property listings...");
    for (const p of PROPERTIES) {
      const userId = createdUsers[p.ownerEmail];
      const slug = p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const images = [img(`${p.imgBase}-1`), img(`${p.imgBase}-2`), img(`${p.imgBase}-3`)];
      const existing = await prisma.property.findFirst({ where: { slug, deletedAt: null } });
      if (!existing) {
        await prisma.property.create({
          data: {
            slug,
            title: p.title,
            description: p.desc,
            price: p.price,
            currency: "KES",
            pricePeriod: p.pricePeriod,
            propertyType: p.type,
            listingPurpose: p.purpose,
            status: "AVAILABLE",
            moderationStatus: "APPROVED",
            isPublished: true,
            publishedAt: now,
            reviewedAt: now,
            reviewedBy: adminId,
            address: p.address,
            city: p.city,
            region: p.region,
            country: "Kenya",
            bedrooms: p.beds,
            bathrooms: p.baths,
            area: p.area,
            features: p.features,
            images,
            agentId: userId,
            version: 1
          }
        });
      }
    }
    console.log(`  ${PROPERTIES.length} properties created`);
    console.log("\n[7/7] Service listings...");
    for (const s of SERVICES) {
      const userId = createdUsers[s.ownerEmail];
      const category = await prisma.serviceCategory.findUnique({ where: { slug: s.categorySlug } });
      if (!category) {
        console.warn(`  Category ${s.categorySlug} not found \u2014 skipping`);
        continue;
      }
      const existing = await prisma.serviceListing.findFirst({ where: { title: s.title, userId } });
      if (!existing) {
        await prisma.serviceListing.create({
          data: {
            userId,
            categoryId: category.id,
            title: s.title,
            description: s.desc,
            price: s.price,
            currency: "KES",
            pricePeriod: s.pricePeriod,
            city: s.city,
            region: s.region,
            location: s.location,
            images: [img(`${s.imgBase}-1`), img(`${s.imgBase}-2`)],
            status: "ACTIVE",
            moderationStatus: "APPROVED",
            reviewedAt: now,
            reviewedBy: adminId
          }
        });
      }
    }
    console.log(`  ${SERVICES.length} service listings created`);
  }
  console.log("\n=== Seed complete ===");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
}).finally(async () => {
  await prisma.$disconnect();
});
