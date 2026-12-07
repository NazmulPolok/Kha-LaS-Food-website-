/**
 * খাlLaas — 24-Hour Free Ad Wall & Admin Moderation
 *
 * State model
 *  - When the API is reachable the SERVER is the source of truth: placement (live/queue/pending),
 *    approval mode, 24h expiry and FIFO promotion all happen server-side, so every visitor sees
 *    the same wall. Nothing from the server is written to localStorage.
 *  - When the API is offline the wall falls back to a local-only demo mode (localStorage), which
 *    never auto-seeds fake ads. Sample ads must be loaded explicitly from the admin console.
 *
 * All card/admin buttons use data-adw attributes + one delegated listener, so vendor-supplied text
 * is never interpolated into inline JavaScript.
 */
(function () {
  window.FH = window.FH || {};

  const LIMITS = { '2x2': 2, '2x1': 6, '1x2': 4, '1x1': 16 };
  const TOTAL_CAPACITY = 28;
  const SIZES = ['2x2', '2x1', '1x2', '1x1'];
  const SIZE_KEY = { '2x2': 'hero', '2x1': 'wide', '1x2': 'tall', '1x1': 'square' };
  const TTL = 24 * 3600 * 1000;

  const STORAGE_KEYS = {
    LIVE: 'khalas_ads_live',
    QUEUE: 'khalas_ads_queue',
    PENDING: 'khalas_ads_pending',
    AUTO_APPROVE: 'khalas_ads_auto_approve'
  };

  const PRESETS = [
    { id: 'fire', name: 'Fire Discount', bn: 'ফায়ার ডিসকাউন্ট', icon: 'fa-fire', desc: 'Fiery red & charcoal embers', sampleBg: 'from-red-600 to-amber-600' },
    { id: 'gold', name: 'Royal Biryani Gold', bn: 'রয়্যাল বিরিয়ানি গোল্ড', icon: 'fa-crown', desc: 'Regal obsidian black & gold foil', sampleBg: 'from-amber-500 to-yellow-300' },
    { id: 'neon', name: 'Midnight Street Neon', bn: 'মিডনাইট স্ট্রিট নিয়ন', icon: 'fa-bolt', desc: 'Dhaka nightlife cyan & violet', sampleBg: 'from-purple-600 to-cyan-400' },
    { id: 'emerald', name: 'Fresh Combo Emerald', bn: 'ফ্রেশ কম্বো এমারেল্ড', icon: 'fa-leaf', desc: 'Lush dark jade & fresh mint', sampleBg: 'from-emerald-500 to-teal-400' },
    { id: 'crimson', name: 'Grand Opening Crimson', bn: 'গ্র্যান্ড ওপেনিং ক্রিমসন', icon: 'fa-star', desc: 'Ruby crimson & festive sparkle', sampleBg: 'from-rose-600 to-pink-500' },
    { id: 'deshi', name: 'Deshi Cart Classic', bn: 'দেশি কার্ট ক্লাসিক', icon: 'fa-bowl-rice', desc: 'Dhaka street terracotta & mustard', sampleBg: 'from-amber-600 to-orange-500' }
  ];

  // Stored/submitted values stay English; only the labels are translated.
  const CATEGORIES = ['Discount / % Off', 'Combo / Platter', 'Grand Opening', 'Late Night / Street Food'];
  const CAT_KEY = {
    'Discount / % Off': 'catDiscount',
    'Combo / Platter': 'catCombo',
    'Grand Opening': 'catOpening',
    'Late Night / Street Food': 'catNight'
  };

  /* ------------------------------------------------------------------ i18n */
  const TR = {
    en: {
      wallTitle: 'Free Ad Wall', wallSub: 'Free promo board for Dhaka food spots • every ad runs for 24 hours',
      back: 'Back to Live Map', backShort: 'Map', post: 'Post Free Ad', postShort: 'Post', myAds: 'My Ads',
      all: 'All', catDiscount: 'Discount / % Off', catCombo: 'Combo / Platter', catOpening: 'Grand Opening', catNight: 'Late Night / Street Food',
      hero: 'Hero Mega', wide: 'Wide Banner', tall: 'Tall Poster', square: 'Square Card',
      liveSlots: 'Live slots', liveWord: 'Live', queueWord: 'Queue', loading: 'Loading ads…',
      emptyTitle: 'No active ads in this category', emptyBody: 'Be the first to feature your cart or food spot on the 24-hour Free Ad Wall.', emptyCta: 'Post Free Ad Now',
      viewMap: 'View on Map', viewShort: 'View', mapShort: 'Map', copyCode: 'Copy promo code', copied: 'Copied promo code: {code}', codeIs: 'Code: {code}',
      sample: 'Sample', dhaka: 'Dhaka', roadside: 'Roadside spot in Dhaka',
      cardLabel: '{headline} — {spot}. Open on map',
      // submit form
      formTitle: 'Create Free 24-Hour Banner Ad', postingAs: 'Posting as:', signInPrompt: 'To run ads and special offers, create an account or sign in. A 6-digit OTP verification code will be sent to your email.',
      selSpot: 'Select Restaurant / Roadside Cart', customSpot: '+ Enter Custom Roadside Cart / Vendor', vendorName: 'Vendor / Cart Name', vendorArea: 'Location / Area',
      vendorNamePh: 'e.g. Bailey Road Khichuri', vendorAreaPh: 'e.g. Bailey Road, Dhaka',
      chooseSize: 'Choose Block Size & Placement', sizeSquare: '1x1 Card', sizeSquareD: 'Square', sizeWide: '2x1 Banner', sizeWideD: 'Wide strip', sizeTall: '1x2 Poster', sizeTallD: 'Tall pillar', sizeHero: '2x2 Hero', sizeHeroD: 'Mega spotlight',
      slotsFree: '{n} free', slotsFull: 'Full • {n} waiting',
      offerCat: 'Offer Category', presets: 'Banner Style (6 themes)', headline: 'Promo Headline', headlinePh: 'e.g. Buy 1 Get 1 Royal Kacchi Platter',
      subtext: 'Subtext / Offer Details', subtextPh: 'e.g. Free clay pot borhani with all full platters after 8:00 PM.',
      tagLabel: 'Highlight Badge Tag', tagPh: 'e.g. 50% OFF, BOGO', promoLabel: 'Promo Code (Optional)', promoPh: 'e.g. KHALLAAS24',
      livePreview: 'Live Card Preview', previewNote: 'Simulated wall mockup', rule24: '24-Hour Expiry Rule', rule24Body: 'Every live ad stays for exactly 24 hours. If slots are full, it waits in the queue for that block size.',
      instant: 'Instant publish is on', moderated: 'Ads are reviewed before going live', cancel: 'Cancel', preview: 'Preview', hidePreview: 'Hide preview', submit: 'Publish Free Ad (24 Hours)', submitting: 'Submitting…',
      needHeadline: 'Please provide a promotional headline.', needName: 'Please enter the vendor / cart name.', needSignIn: 'Please sign in or create an account to post an ad.',
      postedLive: 'Your ad is LIVE on the wall for 24 hours!', postedQueued: 'All {size} slots are full. Your ad is #{pos} in the waiting queue.', postedPending: 'Ad submitted! It will appear after review — track it in My Ads.',
      postFailed: 'Could not post your ad: {err}',
      // my ads
      myAdsTitle: 'My Ads', myAdsEmpty: 'You have not posted any ads yet.', myAdsSignIn: 'Sign in to see the ads you have posted.',
      stLive: 'Live', stQueued: 'Queued', stPending: 'Waiting for review', stExpired: 'Expired', stRejected: 'Not approved', stRemoved: 'Removed',
      timeLeft: '{t} left', queuePos: 'Position #{n} in the {size} queue', submittedAt: 'Submitted {t}', withdraw: 'Withdraw', postAnother: 'Post another ad', close: 'Close',
      withdrawTitle: 'Withdraw this ad?', withdrawBody: '"{h}" will be removed and cannot be restored.', withdrawn: 'Ad withdrawn.',
      // admin
      admTitle: 'Admin Moderation & Ad Queue', admSub: 'Control 24h approval, slot capacity, force expiry and the FIFO queue', admPrivate: 'Private Route', admBack: 'Back to Public Site',
      admPolicy: 'Approval Policy:', admAuto: 'Mode: Auto-Publish (skip approval)', admManual: 'Mode: Manual Approval Required',
      tabPending: 'Pending Approvals', tabLive: 'Live Ads Manager', tabQueue: 'Waiting Queue',
      demoLoad: 'Load demo ads', demoClear: 'Remove demo ads',
      admNoAccess: 'Admin access required', admNoAccessBody: 'Sign in with an admin account to moderate ads.', signIn: 'Sign in',
      noPending: 'No submissions pending approval', noPendingBody: 'New vendor submissions will appear here for moderation.',
      approve: 'Approve', reject: 'Reject', forceExpire: 'Force Expire', makeLive: 'Make Live', removeQueue: 'Remove from queue',
      colSize: 'Size & Theme', colSpot: 'Restaurant / Spot', colHeadline: 'Headline', colTime: 'Time Left', colAction: 'Action',
      activeLive: 'Active Live Ads ({n})', forceHint: 'Force expiring an ad promotes the next one in the queue', slotsWord: 'Slots',
      queueEmpty: 'Queue is currently empty', queueEmptyBody: 'When slots for a block size are full, approved ads wait here.', waiting: '{n} waiting', noneQueued: 'No ads queued for this size.', queueSuffix: 'Queue',
      by: 'By', tagWord: 'Tag', codeWord: 'Code',
      cRejectT: 'Reject this ad?', cRejectB: '"{h}" will not be published. The submitter will see it as not approved.', cRejectY: 'Reject',
      cExpireT: 'Expire this ad now?', cExpireB: '"{h}" will come down immediately and the next queued ad (if any) goes live.', cExpireY: 'Expire now',
      cRemoveT: 'Remove from queue?', cRemoveB: '"{h}" will be removed from the waiting queue.', cRemoveY: 'Remove',
      cDemoAddT: 'Load demo ads?', cDemoAddB: 'This adds sample ads (marked SAMPLE) to this browser only. Real ads are not touched.', cDemoAddY: 'Load demo ads',
      cDemoDelT: 'Remove demo ads?', cDemoDelB: 'All sample ads are removed from this browser. Real ads are not touched.', cDemoDelY: 'Remove',
      keep: 'Keep',
      approvedLive: 'Approved! "{h}" is now LIVE.', approvedQueued: 'Approved! {size} slots are full — placed at #{pos} in the queue.', rejected: 'Rejected "{h}".',
      expiredToast: 'Ad expired and its slot was freed.', promoted: 'Promoted "{h}" to LIVE.', removedToast: 'Removed "{h}" from the queue.',
      modeAutoOn: 'Approval mode: auto-publish', modeManualOn: 'Approval mode: manual approval', actionFailed: 'Action failed: {err}'
    },
    bn: {
      wallTitle: 'ফ্রি অ্যাড ওয়াল', wallSub: 'ঢাকার খাবারের জায়গার ফ্রি প্রচার বোর্ড • প্রতিটি বিজ্ঞাপন ২৪ ঘণ্টা চলে',
      back: 'লাইভ ম্যাপে ফিরুন', backShort: 'ম্যাপ', post: 'ফ্রি অ্যাড দিন', postShort: 'পোস্ট', myAds: 'আমার অ্যাড',
      all: 'সব', catDiscount: 'ডিসকাউন্ট / % ছাড়', catCombo: 'কম্বো / প্ল্যাটার', catOpening: 'গ্র্যান্ড ওপেনিং', catNight: 'রাতের / স্ট্রিট ফুড',
      hero: 'হিরো মেগা', wide: 'ওয়াইড ব্যানার', tall: 'টল পোস্টার', square: 'স্কোয়ার কার্ড',
      liveSlots: 'লাইভ স্লট', liveWord: 'লাইভ', queueWord: 'কিউ', loading: 'অ্যাড লোড হচ্ছে…',
      emptyTitle: 'এই ক্যাটাগরিতে কোনো সক্রিয় অ্যাড নেই', emptyBody: '২৪ ঘণ্টার ফ্রি অ্যাড ওয়ালে আপনার কার্ট বা দোকান সবার আগে তুলে ধরুন।', emptyCta: 'এখনই ফ্রি অ্যাড দিন',
      viewMap: 'ম্যাপে দেখুন', viewShort: 'দেখুন', mapShort: 'ম্যাপ', copyCode: 'প্রোমো কোড কপি করুন', copied: 'প্রোমো কোড কপি হয়েছে: {code}', codeIs: 'কোড: {code}',
      sample: 'নমুনা', dhaka: 'ঢাকা', roadside: 'ঢাকার রাস্তার পাশের দোকান',
      cardLabel: '{headline} — {spot}। ম্যাপে খুলুন',
      formTitle: 'ফ্রি ২৪ ঘণ্টার ব্যানার অ্যাড তৈরি করুন', postingAs: 'অ্যাকাউন্ট:', signInPrompt: 'বিজ্ঞাপন (Ads) দিতে হলে একটি অ্যাকাউন্ট খুলুন বা সাইন ইন করুন। অ্যাকাউন্ট ভেরিফাই করার জন্য আপনার ইমেইলে একটি ৬-সংখ্যার OTP কোড পাঠানো হবে।',
      selSpot: 'রেস্টুরেন্ট / রাস্তার পাশের কার্ট বেছে নিন', customSpot: '+ নিজের কার্ট / দোকানের নাম লিখুন', vendorName: 'দোকান / কার্টের নাম', vendorArea: 'এলাকা',
      vendorNamePh: 'যেমন: বেইলি রোড খিচুড়ি', vendorAreaPh: 'যেমন: বেইলি রোড, ঢাকা',
      chooseSize: 'ব্লকের সাইজ বেছে নিন', sizeSquare: '১x১ কার্ড', sizeSquareD: 'স্কোয়ার', sizeWide: '২x১ ব্যানার', sizeWideD: 'চওড়া স্ট্রিপ', sizeTall: '১x২ পোস্টার', sizeTallD: 'লম্বা পিলার', sizeHero: '২x২ হিরো', sizeHeroD: 'মেগা স্পটলাইট',
      slotsFree: '{n}টি খালি', slotsFull: 'পূর্ণ • {n}টি অপেক্ষায়',
      offerCat: 'অফারের ক্যাটাগরি', presets: 'ব্যানারের স্টাইল (৬টি থিম)', headline: 'প্রোমো হেডলাইন', headlinePh: 'যেমন: রয়্যাল কাচ্চি প্ল্যাটারে ১টি কিনলে ১টি ফ্রি',
      subtext: 'অফারের বিবরণ', subtextPh: 'যেমন: রাত ৮টার পরে ফুল প্ল্যাটারে ফ্রি বোরহানি।',
      tagLabel: 'হাইলাইট ব্যাজ', tagPh: 'যেমন: ৫০% ছাড়, BOGO', promoLabel: 'প্রোমো কোড (ঐচ্ছিক)', promoPh: 'যেমন: KHALLAAS24',
      livePreview: 'লাইভ কার্ড প্রিভিউ', previewNote: 'ওয়ালের নমুনা', rule24: '২৪ ঘণ্টার মেয়াদ', rule24Body: 'প্রতিটি লাইভ অ্যাড ঠিক ২৪ ঘণ্টা থাকে। স্লট পূর্ণ থাকলে ওই সাইজের কিউতে অপেক্ষা করে।',
      instant: 'সরাসরি পাবলিশ চালু আছে', moderated: 'লাইভ হওয়ার আগে অ্যাড রিভিউ হয়', cancel: 'বাতিল', preview: 'প্রিভিউ', hidePreview: 'প্রিভিউ লুকান', submit: 'ফ্রি অ্যাড পাবলিশ করুন (২৪ ঘণ্টা)', submitting: 'জমা হচ্ছে…',
      needHeadline: 'একটি হেডলাইন লিখুন।', needName: 'দোকান / কার্টের নাম লিখুন।', needSignIn: 'অ্যাড দিতে সাইন ইন বা অ্যাকাউন্ট খুলুন।',
      postedLive: 'আপনার অ্যাড ২৪ ঘণ্টার জন্য ওয়ালে লাইভ হয়েছে!', postedQueued: '{size} স্লট পূর্ণ। আপনার অ্যাড কিউতে #{pos} নম্বরে আছে।', postedPending: 'অ্যাড জমা হয়েছে! রিভিউয়ের পর দেখা যাবে — "আমার অ্যাড"-এ অবস্থা দেখুন।',
      postFailed: 'অ্যাড দেওয়া যায়নি: {err}',
      myAdsTitle: 'আমার অ্যাড', myAdsEmpty: 'আপনি এখনো কোনো অ্যাড দেননি।', myAdsSignIn: 'আপনার অ্যাড দেখতে সাইন ইন করুন।',
      stLive: 'লাইভ', stQueued: 'কিউতে', stPending: 'রিভিউয়ের অপেক্ষায়', stExpired: 'মেয়াদ শেষ', stRejected: 'অনুমোদিত হয়নি', stRemoved: 'সরানো হয়েছে',
      timeLeft: '{t} বাকি', queuePos: '{size} কিউতে #{n} নম্বরে', submittedAt: 'জমা: {t}', withdraw: 'প্রত্যাহার', postAnother: 'আরেকটি অ্যাড দিন', close: 'বন্ধ করুন',
      withdrawTitle: 'অ্যাডটি প্রত্যাহার করবেন?', withdrawBody: '"{h}" মুছে যাবে, ফেরানো যাবে না।', withdrawn: 'অ্যাড প্রত্যাহার করা হয়েছে।',
      admTitle: 'অ্যাডমিন মডারেশন ও অ্যাড কিউ', admSub: '২৪ ঘণ্টার অনুমোদন, স্লট ক্ষমতা, জোরপূর্বক মেয়াদ শেষ ও FIFO কিউ নিয়ন্ত্রণ', admPrivate: 'প্রাইভেট', admBack: 'পাবলিক সাইটে ফিরুন',
      admPolicy: 'অনুমোদন নীতি:', admAuto: 'মোড: অটো-পাবলিশ (অনুমোদন ছাড়া)', admManual: 'মোড: ম্যানুয়াল অনুমোদন প্রয়োজন',
      tabPending: 'অনুমোদনের অপেক্ষায়', tabLive: 'লাইভ অ্যাড', tabQueue: 'অপেক্ষার কিউ',
      demoLoad: 'ডেমো অ্যাড লোড করুন', demoClear: 'ডেমো অ্যাড সরান',
      admNoAccess: 'অ্যাডমিন অ্যাক্সেস প্রয়োজন', admNoAccessBody: 'অ্যাড মডারেট করতে অ্যাডমিন অ্যাকাউন্টে সাইন ইন করুন।', signIn: 'সাইন ইন',
      noPending: 'অনুমোদনের অপেক্ষায় কিছু নেই', noPendingBody: 'নতুন জমা দেওয়া অ্যাড এখানে দেখা যাবে।',
      approve: 'অনুমোদন', reject: 'বাতিল', forceExpire: 'মেয়াদ শেষ করুন', makeLive: 'লাইভ করুন', removeQueue: 'কিউ থেকে সরান',
      colSize: 'সাইজ ও থিম', colSpot: 'রেস্টুরেন্ট / স্পট', colHeadline: 'হেডলাইন', colTime: 'বাকি সময়', colAction: 'অ্যাকশন',
      activeLive: 'সক্রিয় লাইভ অ্যাড ({n})', forceHint: 'মেয়াদ শেষ করলে কিউয়ের পরের অ্যাড লাইভ হবে', slotsWord: 'স্লট',
      queueEmpty: 'কিউ এখন খালি', queueEmptyBody: 'কোনো সাইজের স্লট পূর্ণ হলে অনুমোদিত অ্যাড এখানে অপেক্ষা করে।', waiting: '{n}টি অপেক্ষায়', noneQueued: 'এই সাইজে কোনো অ্যাড কিউতে নেই।', queueSuffix: 'কিউ',
      by: 'জমা দিয়েছেন', tagWord: 'ট্যাগ', codeWord: 'কোড',
      cRejectT: 'অ্যাডটি বাতিল করবেন?', cRejectB: '"{h}" প্রকাশ হবে না। জমাদাতা এটি "অনুমোদিত হয়নি" দেখবেন।', cRejectY: 'বাতিল করুন',
      cExpireT: 'এখনই মেয়াদ শেষ করবেন?', cExpireB: '"{h}" এখনই নেমে যাবে এবং কিউয়ের পরের অ্যাড (থাকলে) লাইভ হবে।', cExpireY: 'এখনই শেষ করুন',
      cRemoveT: 'কিউ থেকে সরাবেন?', cRemoveB: '"{h}" অপেক্ষার কিউ থেকে সরে যাবে।', cRemoveY: 'সরান',
      cDemoAddT: 'ডেমো অ্যাড লোড করবেন?', cDemoAddB: 'শুধু এই ব্রাউজারে নমুনা অ্যাড (নমুনা চিহ্নিত) যোগ হবে। আসল অ্যাডে হাত পড়বে না।', cDemoAddY: 'ডেমো লোড করুন',
      cDemoDelT: 'ডেমো অ্যাড সরাবেন?', cDemoDelB: 'এই ব্রাউজার থেকে সব নমুনা অ্যাড মুছে যাবে। আসল অ্যাডে হাত পড়বে না।', cDemoDelY: 'সরান',
      keep: 'থাক',
      approvedLive: 'অনুমোদিত! "{h}" এখন লাইভ।', approvedQueued: 'অনুমোদিত! {size} স্লট পূর্ণ — কিউতে #{pos} নম্বরে।', rejected: '"{h}" বাতিল করা হয়েছে।',
      expiredToast: 'অ্যাডের মেয়াদ শেষ, স্লট খালি হয়েছে।', promoted: '"{h}" লাইভ করা হয়েছে।', removedToast: '"{h}" কিউ থেকে সরানো হয়েছে।',
      modeAutoOn: 'অনুমোদন মোড: অটো-পাবলিশ', modeManualOn: 'অনুমোদন মোড: ম্যানুয়াল', actionFailed: 'কাজটি হয়নি: {err}'
    }
  };

  const lang = () => (FH.i18n && FH.i18n.get && FH.i18n.get()) || 'en';
  function t(key, vars) {
    const dict = TR[lang()] || TR.en;
    let s = dict[key] != null ? dict[key] : (TR.en[key] != null ? TR.en[key] : key);
    if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }
  const num = n => (FH.num ? FH.num(n) : String(n));
  const sizeName = s => t(SIZE_KEY[s]);
  const catLabel = c => (CAT_KEY[c] ? t(CAT_KEY[c]) : c);
  const presetName = p => (lang() === 'bn' ? p.bn : p.name);

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ESC_MAP[c]);
  const toast = m => { if (FH.toast) FH.toast(m); };

  /* ----------------------------------------------------------------- state */
  let liveAds = [];
  let queuedAds = [];
  let pendingAds = [];
  let autoApproveSetting = false;
  let serverMode = false;     // true once the API answered
  let isAdmin = false;        // only meaningful in serverMode
  let loaded = false;         // first sync attempt finished
  let serverQueueCounts = null;
  let activeFilter = 'All';
  let activeAdminTab = 'pending';
  let countdownInterval = null;
  let lastExpirySync = 0;

  function formatCountdown(ms) {
    if (ms <= 0) return '00:00:00';
    const total = Math.floor(ms / 1000);
    const p = n => String(n).padStart(2, '0');
    return `${p(Math.floor(total / 3600))}:${p(Math.floor((total % 3600) / 60))}:${p(total % 60)}`;
  }

  function loadState() {
    try {
      liveAds = JSON.parse(localStorage.getItem(STORAGE_KEYS.LIVE) || '[]');
      queuedAds = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE) || '[]');
      pendingAds = JSON.parse(localStorage.getItem(STORAGE_KEYS.PENDING) || '[]');
      autoApproveSetting = JSON.parse(localStorage.getItem(STORAGE_KEYS.AUTO_APPROVE) || 'false');
    } catch (e) {
      liveAds = []; queuedAds = []; pendingAds = []; autoApproveSetting = false;
    }
    // Older builds auto-seeded invented "ad-seed-*" promotions. Drop them; real ads are kept.
    const notLegacy = a => a && !String(a.id || '').startsWith('ad-seed-');
    liveAds = liveAds.filter(notLegacy);
    queuedAds = queuedAds.filter(notLegacy);
    pendingAds = pendingAds.filter(notLegacy);
    saveState();
  }

  // Local (offline) persistence only. Server data is never written to localStorage.
  function saveState() {
    if (serverMode) return;
    try {
      localStorage.setItem(STORAGE_KEYS.LIVE, JSON.stringify(liveAds));
      localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(queuedAds));
      localStorage.setItem(STORAGE_KEYS.PENDING, JSON.stringify(pendingAds));
      localStorage.setItem(STORAGE_KEYS.AUTO_APPROVE, JSON.stringify(autoApproveSetting));
    } catch (e) { /* storage full / disabled */ }
  }

  const findAd = id => liveAds.find(a => a.id === id) || queuedAds.find(a => a.id === id) || pendingAds.find(a => a.id === id);
  const hasDemo = () => [...liveAds, ...queuedAds, ...pendingAds].some(a => a.demo);

  /* ------------------------------------------------------------- demo data */
  // [size, preset, category, spot, area, headline, subtext, tag, code, hoursLeft]
  const DEMO_LIVE = [
    ['2x2', 'gold', 'Combo / Platter', 'Old Dhaka Kacchi House', 'Nazira Bazar, Old Dhaka', 'Royal Kacchi Platter with Clay Pot Borhani', 'Slow-cooked mutton kacchi feast with double potatoes and 2 chilled borhanis.', '40% OFF', 'ROYAL40', 19],
    ['2x2', 'neon', 'Late Night / Street Food', 'Skyline Rooftop Grill', 'Gulshan 2, Dhaka', 'Midnight Charcoal BBQ & Acoustic Lounge', 'Unlimited grilled chicken wings and live charcoal kebab till 2:00 AM.', 'MIDNIGHT BBQ', 'SKYLINE24', 21],
    ['2x1', 'deshi', 'Late Night / Street Food', 'Lakeside Fuchka Cart', 'Dhanmondi Lake', 'Unlimited Spicy Tetul Fuchka Refills', '4 tamarind dips with grated egg. Free refills on spicy tok!', '৳99 ONLY', 'FUCHKA99', 16],
    ['2x1', 'emerald', 'Discount / % Off', 'Banani Thai Garden', 'Road 11, Banani', 'Buy 1 Get 1 Spicy Tom Yum Soup Bowl', 'Lemongrass, jumbo prawns and fresh lime chili broth.', 'BOGO FREE', 'TOMYUM', 13],
    ['2x1', 'fire', 'Discount / % Off', 'Mohammadpur Kabab Hub', 'Town Hall Market', 'Hot Butter Naan + Seekh Kabab Combo', 'Clay tandoor naan with beef seekh and mint raita.', '25% OFF', 'KABAB25', 10],
    ['1x2', 'deshi', 'Late Night / Street Food', 'Bakarkhani Heritage', 'Lalbagh, Old Dhaka', 'Authentic Crispy Ghee Bakarkhani', 'Handcrafted layered pastry served warm with malai tea.', 'HERITAGE', 'BAKAR', 17],
    ['1x2', 'crimson', 'Discount / % Off', 'Khilgaon Pizza Cart', 'Taltola, Khilgaon', 'Artisan Wood-Fired Slice Rush', 'Double pepperoni and mozzarella with garlic dip.', '30% OFF', 'PIZZAFUN', 6],
    ['1x1', 'gold', 'Combo / Platter', 'Old Dhaka Kacchi', 'Old Dhaka', 'Extra Mutton Boti Addon', 'Add extra spicy mutton pieces for ৳99', 'ADDON ৳99', '', 20],
    ['1x1', 'deshi', 'Late Night / Street Food', 'Lakeside Fuchka', 'Dhanmondi', 'Special Doi Fuchka Plate', 'Sweet curd, tamarind and chili crunch', 'TOP RATED', 'DOI10', 15],
    ['1x1', 'fire', 'Discount / % Off', 'Uttara Burger Hub', 'Sector 3, Uttara', 'Smash Beef Cheeseburger', 'Double beef patty with secret sauce', '20% OFF', 'SMASH20', 18],
    ['1x1', 'neon', 'Late Night / Street Food', 'Gulshan Shawarma', 'Gulshan 1', 'Jumbo Chicken Shawarma', 'Pickles and garlic toum', 'BOGO', 'TOUM', 9],
    ['1x1', 'emerald', 'Combo / Platter', 'Dhaka Momos Cart', 'Banani', 'Steamed Darjeeling Momos', 'Fiery chili dip & clear veg broth', '12 PCS ৳150', '', 14],
    ['1x1', 'deshi', 'Grand Opening', 'Bashundhara Dosa Point', 'Gate 2, Bashundhara', 'Crispy Butter Masala Dosa', 'Coconut chutney and piping sambar', 'NEW OPENING', 'DOSA', 23]
  ];
  const DEMO_QUEUE = [
    ['2x1', 'neon', 'Late Night / Street Food', 'Gulshan Shawarma Express', 'Gulshan 2, Dhaka', 'Lebanese Cheesy Shawarma Roll', 'Charcoal grilled chicken with mozzarella pull.', 'BUY 1 GET 1', 'SHAWARMA'],
    ['1x1', 'crimson', 'Grand Opening', 'Dhanmondi Ice Cream Cart', 'Dhanmondi 8/A', 'Rolled Ice Cream Rolls', 'Fresh fruit rolls on frozen grill plate', 'NEW', 'ROLLS']
  ];
  const DEMO_PENDING = [
    ['2x1', 'emerald', 'Combo / Platter', 'Banani Thai Garden', 'Road 11, Banani', 'Weekend Thai BBQ Platter Special', 'Satay skewers, prawn pad thai and Thai iced tea.', '35% OFF', 'THAIBBQ'],
    ['1x1', 'fire', 'Late Night / Street Food', 'Khilgaon Naga Wings Hub', 'Taltola, Khilgaon', 'Ghost Pepper Naga Wings Challenge', 'Sylheti naga morich wings. Can you finish 6?', 'SPICY HIT', 'NAGA99']
  ];

  function demoAd(row, status, i, now) {
    const [blockSize, preset, category, spotName, spotArea, headline, subtext, highlightTag, promoCode, hours] = row;
    const ad = {
      id: `demo-${status.toLowerCase()}-${i}`, demo: true, spotId: null, spotName, spotArea, blockSize, category, preset,
      headline, subtext, highlightTag, promoCode: promoCode || null, status,
      submittedAt: now - (i + 1) * 20 * 60000, approvedAt: null, queuedAt: null, expiresAt: null
    };
    if (status === 'LIVE') { ad.approvedAt = ad.submittedAt; ad.expiresAt = now + hours * 3600000; }
    if (status === 'QUEUED') { ad.approvedAt = ad.submittedAt; ad.queuedAt = ad.submittedAt; }
    return ad;
  }

  function loadDemoAds() {
    const now = Date.now();
    DEMO_LIVE.forEach((r, i) => liveAds.push(demoAd(r, 'LIVE', i, now)));
    DEMO_QUEUE.forEach((r, i) => queuedAds.push(demoAd(r, 'QUEUED', i, now)));
    DEMO_PENDING.forEach((r, i) => pendingAds.push(demoAd(r, 'PENDING_APPROVAL', i, now)));
    saveState();
    renderAll();
  }

  function clearDemoAds() {
    liveAds = liveAds.filter(a => !a.demo);
    queuedAds = queuedAds.filter(a => !a.demo);
    pendingAds = pendingAds.filter(a => !a.demo);
    saveState();
    renderAll();
  }

  /* --------------------------------------------------------- server syncing */
  function syncRemoteAds() {
    if (!FH.db || typeof FH.db.listAds !== 'function') { loaded = true; renderAll(); return Promise.resolve(); }
    return FH.db.listAds().then(res => {
      if (!res || !Array.isArray(res.ads)) throw new Error('bad response');
      serverMode = true;
      isAdmin = !!res.isAdmin;
      autoApproveSetting = !!res.autoApprove;
      serverQueueCounts = res.queueCounts || null;
      liveAds = res.ads.filter(a => a.status === 'LIVE');
      queuedAds = res.ads.filter(a => a.status === 'QUEUED');
      pendingAds = res.ads.filter(a => a.status === 'PENDING_APPROVAL');
    }).catch(err => {
      if (serverMode) console.warn('[FH.adWall] Sync failed, keeping last server state:', err);
      else console.info('[FH.adWall] API offline — using local-only mode');
    }).then(() => { loaded = true; renderAll(); });
  }

  /* ---------------------------------------------------------- expiry timers */
  function checkExpirations() {
    const now = Date.now();
    if (serverMode) {
      // The server owns expiry; we only ask it for the fresh wall when a countdown hits zero.
      if (liveAds.some(a => a.expiresAt && now >= a.expiresAt) && now - lastExpirySync > 5000) {
        lastExpirySync = now;
        syncRemoteAds();
      } else {
        updateLiveTimers();
      }
      return;
    }

    const expired = liveAds.filter(a => a.expiresAt && now >= a.expiresAt);
    if (!expired.length) { updateLiveTimers(); return; }
    liveAds = liveAds.filter(a => !expired.includes(a));
    expired.forEach(ad => {
      const qi = queuedAds.findIndex(q => q.blockSize === ad.blockSize);
      if (qi !== -1) {
        const promoted = queuedAds.splice(qi, 1)[0];
        promoted.status = 'LIVE';
        promoted.approvedAt = now;
        promoted.expiresAt = now + TTL;
        liveAds.push(promoted);
      }
    });
    saveState();
    renderAll();
  }

  function updateLiveTimers() {
    const now = Date.now();
    document.querySelectorAll('[data-ad-timer-id]').forEach(el => {
      const ad = liveAds.find(a => a.id === el.getAttribute('data-ad-timer-id'));
      if (ad && ad.expiresAt) el.lastChild.textContent = ' ' + formatCountdown(ad.expiresAt - now);
    });
    document.querySelectorAll('[data-admin-timer-id]').forEach(el => {
      const ad = liveAds.find(a => a.id === el.getAttribute('data-admin-timer-id'));
      if (ad && ad.expiresAt) el.textContent = formatCountdown(ad.expiresAt - now);
    });
    document.querySelectorAll('[data-my-timer-id]').forEach(el => {
      const ad = liveAds.find(a => a.id === el.getAttribute('data-my-timer-id'));
      if (ad && ad.expiresAt) el.textContent = t('timeLeft', { t: formatCountdown(ad.expiresAt - now) });
    });
  }

  function getOccupancyData() {
    const counts = {};
    SIZES.forEach(s => { counts[s] = { live: 0, queue: 0, max: LIMITS[s] }; });
    liveAds.forEach(a => { if (counts[a.blockSize]) counts[a.blockSize].live++; });
    if (serverMode && !isAdmin && serverQueueCounts) {
      SIZES.forEach(s => { counts[s].queue = serverQueueCounts[s] || 0; });
    } else {
      queuedAds.forEach(a => { if (counts[a.blockSize]) counts[a.blockSize].queue++; });
    }
    return { counts, totalLive: liveAds.length };
  }

  /* ------------------------------------------------------------- card render */
  const sampleFlag = ad => (ad.demo ? `<span class="ad-sample-flag">${esc(t('sample'))}</span>` : '');
  const timerBadge = (ad, withIcon, extra = '') => `
    <span class="ad-timer-badge ${extra}" ${ad.id && !ad._preview ? `data-ad-timer-id="${esc(ad.id)}"` : ''}>${withIcon ? '<i class="fa-regular fa-clock" aria-hidden="true"></i>' : ''} ${formatCountdown(ad.expiresAt ? Math.max(0, ad.expiresAt - Date.now()) : 0)}</span>`;
  const codeBadge = (ad, extra = '', prefix = '') => ad.promoCode ? `
    <button type="button" class="ad-code-badge ${extra}" data-adw="copy" data-code="${esc(ad.promoCode)}" title="${esc(t('copyCode'))}" aria-label="${esc(t('copyCode'))}: ${esc(ad.promoCode)}">
      <i class="fa-solid fa-ticket preset-accent" aria-hidden="true"></i> ${esc(prefix)}${esc(ad.promoCode)}
    </button>` : '';
  const mapBtn = (label, cls, withIcon = true) => `
    <button type="button" class="preset-btn keep-white ad-map-btn ${cls}" data-adw="map">
      ${withIcon ? '<i class="fa-solid fa-location-dot" aria-hidden="true"></i>' : ''}<span>${esc(label)}</span>
    </button>`;

  function renderAdCard(ad, opts = {}) {
    const preview = !!opts.preview;
    const a = preview ? Object.assign({}, ad, { _preview: true }) : ad;
    // The preset comes from stored data: only known styles may reach the class attribute.
    const preset = PRESETS.some(p => p.id === a.preset) ? a.preset : 'fire';
    const cls = `preset-${preset} ad-size-${esc(a.blockSize)}`;
    const dividers = 'pt-2 border-t border-white/10';
    let body;

    if (a.blockSize === '2x2') {
      body = `
        <div class="flex items-start justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="preset-tag keep-white text-xs font-black uppercase tracking-wider px-2.5 py-1 rounded-md shadow-sm"><i class="fa-solid fa-fire-flame-curved mr-1" aria-hidden="true"></i> ${esc(a.highlightTag || 'SPECIAL')}</span>
            ${timerBadge(a, true)}${sampleFlag(a)}
          </div>
          <span class="text-[11px] font-bold uppercase tracking-wider bg-black/40 px-2 py-0.5 rounded border border-white/10 ad-cat-chip">${esc(catLabel(a.category))}</span>
        </div>
        <div class="my-auto py-3 space-y-1.5 min-h-0">
          <div class="flex items-center gap-1.5 text-sm font-semibold preset-accent min-w-0">
            <i class="fa-solid fa-store shrink-0" aria-hidden="true"></i><span class="truncate">${esc(a.spotName)}</span>
            <span class="opacity-70 text-xs truncate">• ${esc(a.spotArea)}</span>
          </div>
          <h3 class="text-lg md:text-xl font-black text-white leading-tight line-clamp-2">${esc(a.headline)}</h3>
          <p class="text-sm text-slate-200/90 leading-snug line-clamp-2">${esc(a.subtext)}</p>
        </div>
        <div class="${dividers} flex items-center justify-between gap-2">
          <div>${codeBadge(a)}</div>
          ${mapBtn(t('viewMap'), 'px-3.5 py-1.5 rounded-lg text-sm')}
        </div>`;
    } else if (a.blockSize === '2x1') {
      body = `
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="preset-tag keep-white text-xs font-black uppercase tracking-wider px-2 py-0.5 rounded shadow-sm shrink-0">${esc(a.highlightTag || 'DEAL')}</span>
            ${timerBadge(a, true)}${sampleFlag(a)}
          </div>
          <div class="hidden sm:flex items-center gap-1 text-xs font-semibold preset-accent truncate max-w-[45%]"><i class="fa-solid fa-store" aria-hidden="true"></i><span class="truncate">${esc(a.spotName)}</span></div>
        </div>
        <div class="my-auto py-1 min-h-0">
          <h3 class="text-base font-black text-white leading-tight line-clamp-2">${esc(a.headline)}</h3>
          <p class="text-xs text-slate-200/85 leading-snug line-clamp-2 mt-0.5">${esc(a.subtext)}</p>
        </div>
        <div class="${dividers} flex items-center justify-between gap-2">
          <div class="min-w-0">${codeBadge(a) || `<span class="text-xs opacity-75 truncate block">${esc(a.spotName)}</span>`}</div>
          ${mapBtn(t('viewShort'), 'px-3 py-1 rounded-md text-xs')}
        </div>`;
    } else if (a.blockSize === '1x2') {
      body = `
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-1 flex-wrap">
            <span class="preset-tag keep-white text-[11px] font-black uppercase tracking-wider px-2 py-0.5 rounded shadow-sm">${esc(a.highlightTag || 'OFFER')}</span>
            ${timerBadge(a, false)}${sampleFlag(a)}
          </div>
          <div class="text-xs font-semibold preset-accent truncate"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i> ${esc(a.spotArea || a.spotName)}</div>
        </div>
        <div class="my-auto py-2 space-y-1.5 min-h-0">
          <h3 class="text-base font-black text-white leading-snug line-clamp-3">${esc(a.headline)}</h3>
          <p class="text-xs text-slate-200/85 leading-snug line-clamp-3">${esc(a.subtext)}</p>
          ${codeBadge(a, '', t('codeIs', { code: '' }))}
        </div>
        <div class="${dividers} space-y-2">
          <div class="text-xs font-bold text-white truncate"><i class="fa-solid fa-store text-brand" aria-hidden="true"></i> ${esc(a.spotName)}</div>
          ${mapBtn(t('viewMap'), 'w-full justify-center py-1.5 rounded-lg text-xs')}
        </div>`;
    } else {
      body = `
        <div class="flex items-center justify-between gap-1">
          <span class="preset-tag keep-white text-[11px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded shadow-sm truncate">${esc(a.highlightTag || 'FREE')}</span>
          ${timerBadge(a, false, 'ad-timer-sm')}
        </div>
        <div class="my-auto py-1 min-h-0">
          <h4 class="text-sm font-black text-white leading-tight line-clamp-3">${esc(a.headline)}</h4>
          <div class="text-xs font-semibold preset-accent truncate mt-1">${esc(a.spotName)}${sampleFlag(a)}</div>
        </div>
        <div class="pt-1.5 border-t border-white/10 flex items-center justify-between gap-1 text-xs">
          <span class="opacity-75 truncate">${esc(a.spotArea || catLabel(a.category))}</span>
          <span class="font-bold preset-accent shrink-0"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> ${esc(t('mapShort'))}</span>
        </div>`;
    }

    const attrs = preview
      ? ''
      : `role="link" tabindex="0" data-adw="map" data-ad-id="${esc(a.id)}" aria-label="${esc(t('cardLabel', { headline: a.headline, spot: a.spotName }))}"`;
    return `<article class="ad-card ${cls} ${preview ? 'ad-card-static' : 'ad-card-link'}" ${attrs}>${body}</article>`;
  }

  /* ------------------------------------------------------------- wall render */
  function renderWall() {
    const wall = document.querySelector('#promoWallView');
    if (!wall) return;

    if (FH.auth && typeof FH.auth.renderHeader === 'function') {
      FH.auth.renderHeader(document.querySelector('#adwall-auth-header'));
    }

    let filtered = activeFilter === 'All' ? liveAds : liveAds.filter(a => a.category === activeFilter);
    // Big blocks first; `dense` flow then back-fills the gaps with smaller cards.
    filtered = filtered.slice().sort((a, b) => SIZES.indexOf(a.blockSize) - SIZES.indexOf(b.blockSize) || (a.expiresAt || 0) - (b.expiresAt || 0));

    const { counts, totalLive } = getOccupancyData();
    const summaryEl = document.querySelector('#adWallSummaryBar');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <div class="flex items-center gap-2 text-xs whitespace-nowrap overflow-x-auto ad-noscroll" role="list">
          <span role="listitem" class="font-extrabold text-white flex items-center gap-1.5 bg-[#07192f] border border-[#14355f] px-2.5 py-1 rounded-lg shrink-0">
            <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span class="hidden sm:inline">${esc(t('liveSlots'))}:</span><span class="sm:hidden">${esc(t('liveWord'))}</span>
            <span class="text-brand font-black">${num(totalLive)}/${num(TOTAL_CAPACITY)}</span>
          </span>
          ${SIZES.map(s => `
            <span role="listitem" class="bg-[#07192f]/80 border border-[#14355f] px-2 py-1 rounded-md flex items-center gap-1.5 shrink-0" title="${esc(sizeName(s))} (${s})">
              <span class="font-bold text-slate-200"><span class="md:hidden">${s}</span><span class="hidden md:inline">${esc(sizeName(s))} (${s})</span></span>
              <span class="font-semibold ${counts[s].live >= counts[s].max ? 'text-amber-400' : 'text-emerald-400'}">${num(counts[s].live)}/${num(counts[s].max)}</span>
              ${counts[s].queue > 0 ? `<span class="text-slate-400">• <span class="hidden md:inline">${esc(t('queueWord'))}: </span><strong class="text-brand">${num(counts[s].queue)}</strong></span>` : ''}
            </span>`).join('')}
        </div>`;
    }

    const tabs = document.querySelector('#adWallCategoryTabs');
    if (tabs) {
      tabs.innerHTML = ['All', ...CATEGORIES].map(cat => {
        const sel = cat === activeFilter;
        const count = cat === 'All' ? liveAds.length : liveAds.filter(a => a.category === cat).length;
        return `
          <button type="button" data-adw="filter" data-cat="${esc(cat)}" aria-pressed="${sel}" class="ad-filter-btn shrink-0 px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${sel ? 'bg-brand text-white shadow-lg shadow-brand/25 ring-1 ring-brand' : 'bg-[#0c233f] text-slate-300 hover:text-white hover:bg-[#102d50] border border-[#14355f]'}">
            <span>${esc(cat === 'All' ? t('all') : catLabel(cat))}</span>
            <span class="text-[11px] px-1.5 py-0.5 rounded-full ${sel ? 'bg-black/25 text-white' : 'bg-[#07192f] text-slate-400'}">${num(count)}</span>
          </button>`;
      }).join('');
    }

    const grid = document.querySelector('#adBentoGrid');
    if (grid) {
      if (!loaded) {
        grid.innerHTML = `<div class="col-span-full py-16 text-center text-sm text-slate-400" role="status"><i class="fa-solid fa-spinner fa-spin mr-2"></i>${esc(t('loading'))}</div>`;
      } else if (!filtered.length) {
        grid.innerHTML = `
          <div class="col-span-full py-14 text-center space-y-3 bg-[#0c233f]/50 border border-[#14355f] rounded-2xl p-6">
            <div class="w-12 h-12 rounded-2xl bg-brand/10 border border-brand/30 text-brand flex items-center justify-center mx-auto text-xl"><i class="fa-solid fa-bullhorn" aria-hidden="true"></i></div>
            <h3 class="text-base font-bold text-white">${esc(t('emptyTitle'))}</h3>
            <p class="text-sm text-slate-400 max-w-sm mx-auto">${esc(t('emptyBody'))}</p>
            <button type="button" data-adw="post" class="bg-brand hover:bg-brand-hover text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-lg shadow-brand/25 transition inline-flex items-center gap-1.5">
              <i class="fa-solid fa-plus-circle" aria-hidden="true"></i> <span>${esc(t('emptyCta'))}</span>
            </button>
          </div>`;
      } else {
        grid.innerHTML = filtered.map(ad => renderAdCard(ad)).join('');
      }
    }
    applyStatic();
  }

  /* ----------------------------------------------------------- admin render */
  const sizeLabelFull = s => `${sizeName(s)} (${s})`;

  function pendingCard(ad) {
    return `
      <div class="bg-[#0c233f] border border-[#1b3d6a] rounded-2xl p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between text-xs">
          <span class="bg-brand/20 border border-brand/40 text-brand font-bold px-2 py-0.5 rounded text-[11px]">${esc(ad.blockSize)} • ${esc(ad.preset)}</span>
          <span class="text-[11px] text-slate-400">${esc(new Date(ad.submittedAt).toLocaleString())}</span>
        </div>
        <div class="ad-preview-wrapper preview-size-${esc(ad.blockSize)} mx-auto pointer-events-none" inert>${renderAdCard(ad, { preview: true })}</div>
        <div class="text-xs text-slate-300 space-y-0.5">
          <div><span class="text-slate-400">${esc(t('colSpot'))}:</span> <b>${esc(ad.spotName)}</b> (${esc(ad.spotArea || 'Dhaka')})</div>
          ${ad.creatorEmail ? `<div><span class="text-slate-400">${esc(t('by'))}:</span> ${esc(ad.creatorEmail)}</div>` : ''}
          <div><span class="text-slate-400">${esc(t('tagWord'))}:</span> ${esc(ad.highlightTag || '—')}${ad.promoCode ? ` • <span class="text-slate-400">${esc(t('codeWord'))}:</span> <span class="font-mono">${esc(ad.promoCode)}</span>` : ''}</div>
        </div>
        <div class="pt-3 border-t border-[#14355f] flex items-center justify-end gap-2">
          <button type="button" data-adw="reject" data-ad-id="${esc(ad.id)}" class="px-3 py-2 rounded-xl text-xs font-bold bg-rose-950/60 hover:bg-rose-900 border border-rose-500/50 text-rose-300 transition"><i class="fa-solid fa-xmark mr-1" aria-hidden="true"></i> ${esc(t('reject'))}</button>
          <button type="button" data-adw="approve" data-ad-id="${esc(ad.id)}" class="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/30 transition"><i class="fa-solid fa-check mr-1" aria-hidden="true"></i> ${esc(t('approve'))}</button>
        </div>
      </div>`;
  }

  function renderAdmin() {
    const admin = document.querySelector('#adminView');
    if (!admin || admin.classList.contains('hidden')) return;
    applyStatic();

    const { counts, totalLive } = getOccupancyData();
    const toggle = document.querySelector('#adminAutoApproveToggle');
    if (toggle) toggle.checked = autoApproveSetting;
    const modeBadge = document.querySelector('#adminModeBadge');
    if (modeBadge) {
      modeBadge.className = `text-xs font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1.5 border ${autoApproveSetting ? 'bg-emerald-950 border-emerald-500/50 text-emerald-300' : 'bg-amber-950 border-amber-500/50 text-amber-300'}`;
      modeBadge.innerHTML = `<span class="w-2 h-2 rounded-full ${autoApproveSetting ? 'bg-emerald-400' : 'bg-amber-400'}"></span> ${esc(t(autoApproveSetting ? 'admAuto' : 'admManual'))}`;
    }
    const setText = (sel, v) => { const el = document.querySelector(sel); if (el) el.textContent = v; };
    setText('#adminPendingBadge', num(pendingAds.length));
    setText('#adminLiveBadge', `${num(totalLive)}/${num(TOTAL_CAPACITY)}`);
    setText('#adminQueueBadge', num(queuedAds.length));

    // Demo controls only make sense for the local, offline mode.
    const demoBtn = document.querySelector('#btn-admin-demo');
    if (demoBtn) {
      demoBtn.classList.toggle('hidden', serverMode);
      const lbl = demoBtn.querySelector('[data-demo-label]');
      if (lbl) lbl.textContent = t(hasDemo() ? 'demoClear' : 'demoLoad');
    }

    const content = document.querySelector('#adminTabContent');
    if (!content) return;

    if (serverMode && !isAdmin) {
      content.innerHTML = `
        <div class="py-16 text-center space-y-3 bg-[#0c233f] border border-[#14355f] rounded-2xl p-6">
          <i class="fa-solid fa-lock text-amber-400 text-3xl" aria-hidden="true"></i>
          <h4 class="text-base font-bold text-white">${esc(t('admNoAccess'))}</h4>
          <p class="text-sm text-slate-400">${esc(t('admNoAccessBody'))}</p>
          <button type="button" data-adw="admin-signin" class="bg-brand text-white text-sm font-bold px-4 py-2.5 rounded-xl">${esc(t('signIn'))}</button>
        </div>`;
      return;
    }

    if (activeAdminTab === 'pending') {
      content.innerHTML = !pendingAds.length ? `
        <div class="py-16 text-center space-y-2 bg-[#0c233f] border border-[#14355f] rounded-2xl p-6">
          <i class="fa-solid fa-circle-check text-emerald-400 text-3xl" aria-hidden="true"></i>
          <h4 class="text-sm font-bold text-white">${esc(t('noPending'))}</h4>
          <p class="text-xs text-slate-400">${esc(t('noPendingBody'))}</p>
        </div>` : `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${pendingAds.map(pendingCard).join('')}</div>`;
    } else if (activeAdminTab === 'live') {
      content.innerHTML = `
        <div class="space-y-4">
          <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
            ${SIZES.map(s => `
              <div class="bg-[#0c233f] border border-[#14355f] p-3 rounded-xl">
                <div class="text-[11px] font-bold text-slate-400 uppercase">${esc(sizeLabelFull(s))}</div>
                <div class="text-lg font-black ${counts[s].live >= counts[s].max ? 'text-amber-400' : 'text-emerald-400'}">${num(counts[s].live)} / ${num(counts[s].max)} ${esc(t('slotsWord'))}</div>
                <div class="w-full bg-[#07192f] h-1.5 rounded-full mt-1.5 overflow-hidden"><div class="bg-brand h-full" style="width:${(counts[s].live / counts[s].max) * 100}%"></div></div>
              </div>`).join('')}
          </div>
          <div class="bg-[#0c233f] border border-[#14355f] rounded-2xl overflow-hidden shadow-xl">
            <div class="px-4 py-3 border-b border-[#14355f] flex flex-wrap items-center justify-between gap-1">
              <h4 class="text-sm font-bold text-white flex items-center gap-2"><i class="fa-solid fa-satellite-dish text-emerald-400" aria-hidden="true"></i> ${esc(t('activeLive', { n: num(liveAds.length) }))}</h4>
              <span class="text-xs text-slate-400">${esc(t('forceHint'))}</span>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs text-slate-300">
                <thead class="bg-[#07192f] text-[11px] uppercase font-bold text-slate-400 border-b border-[#14355f]">
                  <tr><th class="p-3">${esc(t('colSize'))}</th><th class="p-3">${esc(t('colSpot'))}</th><th class="p-3">${esc(t('colHeadline'))}</th><th class="p-3">${esc(t('colTime'))}</th><th class="p-3 text-right">${esc(t('colAction'))}</th></tr>
                </thead>
                <tbody class="divide-y divide-[#14355f]">
                  ${liveAds.map(ad => `
                    <tr class="hover:bg-[#102d50]/50 transition">
                      <td class="p-3 font-semibold"><span class="bg-[#07192f] border border-[#1b3d6a] px-2 py-0.5 rounded font-mono text-[11px]">${esc(ad.blockSize)}</span> <span class="text-[11px] text-slate-400">(${esc(ad.preset)})</span>${sampleFlag(ad)}</td>
                      <td class="p-3"><div class="font-bold text-white">${esc(ad.spotName)}</div><div class="text-[11px] text-slate-400">${esc(ad.spotArea || 'Dhaka')}</div></td>
                      <td class="p-3 max-w-xs truncate font-medium text-slate-200">${esc(ad.headline)}</td>
                      <td class="p-3 font-mono font-bold text-emerald-400" data-admin-timer-id="${esc(ad.id)}">${formatCountdown(Math.max(0, (ad.expiresAt || 0) - Date.now()))}</td>
                      <td class="p-3 text-right"><button type="button" data-adw="expire" data-ad-id="${esc(ad.id)}" class="px-2.5 py-2 rounded-lg text-xs font-bold bg-amber-950/70 hover:bg-amber-900 border border-amber-500/50 text-amber-300 transition whitespace-nowrap"><i class="fa-solid fa-hourglass-end mr-1" aria-hidden="true"></i> ${esc(t('forceExpire'))}</button></td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>`;
    } else if (activeAdminTab === 'queue') {
      content.innerHTML = !queuedAds.length ? `
        <div class="py-16 text-center space-y-2 bg-[#0c233f] border border-[#14355f] rounded-2xl p-6">
          <i class="fa-solid fa-layer-group text-slate-400 text-3xl" aria-hidden="true"></i>
          <h4 class="text-sm font-bold text-white">${esc(t('queueEmpty'))}</h4>
          <p class="text-xs text-slate-400">${esc(t('queueEmptyBody'))}</p>
        </div>` : `
        <div class="space-y-5">
          ${SIZES.map(size => {
            const inQ = queuedAds.filter(q => q.blockSize === size);
            return `
              <div class="bg-[#0c233f] border border-[#14355f] rounded-2xl p-4 space-y-3">
                <div class="flex items-center justify-between border-b border-[#14355f] pb-2">
                  <h4 class="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2"><span class="w-2 h-2 rounded-full bg-brand"></span>${esc(sizeLabelFull(size))} ${esc(t('queueSuffix'))}</h4>
                  <span class="text-xs font-bold px-2 py-0.5 rounded-full bg-[#07192f] border border-[#1b3d6a] text-slate-400">${esc(t('waiting', { n: num(inQ.length) }))}</span>
                </div>
                ${!inQ.length ? `<div class="text-xs text-slate-400 py-2">${esc(t('noneQueued'))}</div>` : `
                  <div class="space-y-2">
                    ${inQ.map((ad, i) => `
                      <div class="flex flex-wrap items-center justify-between gap-3 bg-[#07192f] border border-[#1b3d6a] rounded-xl p-3">
                        <div class="flex items-center gap-3 min-w-0">
                          <span class="w-7 h-7 rounded-lg bg-brand/20 border border-brand/40 text-brand font-black text-xs flex items-center justify-center shrink-0">#${num(i + 1)}</span>
                          <div class="min-w-0"><div class="text-xs font-bold text-white truncate">${esc(ad.headline)}</div><div class="text-[11px] text-slate-400 truncate">${esc(ad.spotName)} • ${esc(catLabel(ad.category))}</div></div>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                          <button type="button" data-adw="promote" data-ad-id="${esc(ad.id)}" class="px-2.5 py-2 rounded-lg text-xs font-bold bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/50 text-emerald-300 transition"><i class="fa-solid fa-arrow-up mr-1" aria-hidden="true"></i> ${esc(t('makeLive'))}</button>
                          <button type="button" data-adw="remove" data-ad-id="${esc(ad.id)}" class="px-2.5 py-2 rounded-lg text-xs font-bold bg-rose-950/70 hover:bg-rose-900 border border-rose-500/50 text-rose-300 transition" title="${esc(t('removeQueue'))}" aria-label="${esc(t('removeQueue'))}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
                        </div>
                      </div>`).join('')}
                  </div>`}
              </div>`;
          }).join('')}
        </div>`;
    }
  }

  function renderAll() { renderWall(); renderAdmin(); }

  /* ------------------------------------------------------- confirm dialogs */
  function closeConfirm() { const el = document.querySelector('#adw-confirm'); if (el) el.remove(); }

  function confirmDialog({ title, body, yes, danger = true, no }, onYes) {
    closeConfirm();
    const wrap = document.createElement('div');
    wrap.id = 'adw-confirm';
    wrap.className = 'fixed inset-0 z-[3100] bg-black/70 flex items-center justify-center p-4';
    wrap.setAttribute('role', 'alertdialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML = `
      <div class="ad-confirm-panel bg-[#0c233f] border border-[#1b3d6a] rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-3">
        <h3 class="text-base font-black text-white">${esc(title)}</h3>
        <p class="text-sm text-slate-300">${esc(body)}</p>
        <div class="flex justify-end gap-2 pt-1">
          <button type="button" data-no class="px-4 py-2 rounded-xl text-sm font-semibold text-slate-200 bg-[#07192f] border border-[#14355f]">${esc(no || t('cancel'))}</button>
          <button type="button" data-yes class="px-4 py-2 rounded-xl text-sm font-bold text-white ${danger ? 'bg-rose-600 hover:bg-rose-500' : 'bg-brand hover:bg-brand-hover'}">${esc(yes)}</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const noBtn = wrap.querySelector('[data-no]');
    noBtn.onclick = closeConfirm;
    wrap.querySelector('[data-yes]').onclick = () => { closeConfirm(); onYes(); };
    wrap.onclick = e => { if (e.target === wrap) closeConfirm(); };
    wrap.onkeydown = e => { if (e.key === 'Escape') closeConfirm(); };
    noBtn.focus(); // safe default for destructive prompts
  }

  /* ----------------------------------------------------------- admin actions */
  // Runs an action against the server (when online) or the local store (offline demo mode).
  async function runAction(action, adId, localFn, okMsg) {
    const ad = findAd(adId);
    if (!ad) return;
    if (serverMode) {
      try {
        await FH.db.adAction(adId, action);
        await syncRemoteAds();
        if (okMsg) toast(okMsg(ad));
      } catch (e) {
        toast(t('actionFailed', { err: e.message }));
      }
      return;
    }
    localFn(ad);
    saveState();
    renderAll();
    if (okMsg) toast(okMsg(ad));
  }

  function takeFrom(list, id) { const i = list.findIndex(a => a.id === id); return i === -1 ? null : list.splice(i, 1)[0]; }

  function approveAd(adId) {
    let placed = '';
    runAction('approve', adId, ad => {
      takeFrom(pendingAds, adId);
      const now = Date.now();
      ad.approvedAt = now;
      if (liveAds.filter(a => a.blockSize === ad.blockSize).length < LIMITS[ad.blockSize]) {
        ad.status = 'LIVE'; ad.expiresAt = now + TTL; liveAds.push(ad); placed = 'live';
      } else {
        ad.status = 'QUEUED'; ad.queuedAt = now; queuedAds.push(ad); placed = 'queued';
      }
    }, ad => {
      if (serverMode) return t('approvedLive', { h: ad.headline });
      return placed === 'queued'
        ? t('approvedQueued', { size: ad.blockSize, pos: queuedAds.filter(q => q.blockSize === ad.blockSize).length })
        : t('approvedLive', { h: ad.headline });
    });
  }

  function rejectAd(adId) {
    const ad = findAd(adId);
    if (!ad) return;
    confirmDialog({ title: t('cRejectT'), body: t('cRejectB', { h: ad.headline }), yes: t('cRejectY'), no: t('keep') }, () =>
      runAction('reject', adId, () => { takeFrom(pendingAds, adId); }, a => t('rejected', { h: a.headline })));
  }

  function forceExpireAd(adId) {
    const ad = findAd(adId);
    if (!ad) return;
    confirmDialog({ title: t('cExpireT'), body: t('cExpireB', { h: ad.headline }), yes: t('cExpireY'), no: t('keep') }, () =>
      runAction('expire', adId, a => { a.expiresAt = Date.now() - 1000; checkExpirations(); }, () => t('expiredToast')));
  }

  function forcePromoteQueue(adId) {
    runAction('promote', adId, ad => {
      takeFrom(queuedAds, adId);
      ad.status = 'LIVE'; ad.approvedAt = Date.now(); ad.expiresAt = ad.approvedAt + TTL;
      liveAds.push(ad);
    }, ad => t('promoted', { h: ad.headline }));
  }

  function deleteFromQueue(adId) {
    const ad = findAd(adId);
    if (!ad) return;
    confirmDialog({ title: t('cRemoveT'), body: t('cRemoveB', { h: ad.headline }), yes: t('cRemoveY'), no: t('keep') }, () =>
      runAction('remove', adId, () => { takeFrom(queuedAds, adId); }, a => t('removedToast', { h: a.headline })));
  }

  async function toggleAutoApprove(checked) {
    const value = Boolean(checked);
    if (serverMode) {
      try {
        await FH.db.setAdSettings(value);
        autoApproveSetting = value;
      } catch (e) {
        toast(t('actionFailed', { err: e.message }));
      }
    } else {
      autoApproveSetting = value;
      saveState();
    }
    renderAdmin();
    toast(t(autoApproveSetting ? 'modeAutoOn' : 'modeManualOn'));
  }

  function demoAction() {
    if (serverMode) return;
    if (hasDemo()) {
      confirmDialog({ title: t('cDemoDelT'), body: t('cDemoDelB'), yes: t('cDemoDelY'), no: t('keep') }, clearDemoAds);
    } else {
      confirmDialog({ title: t('cDemoAddT'), body: t('cDemoAddB'), yes: t('cDemoAddY'), danger: false }, loadDemoAds);
    }
  }

  function setAdminTab(tab) {
    activeAdminTab = tab;
    document.querySelectorAll('[data-admin-tab]').forEach(el => {
      const on = el.getAttribute('data-admin-tab') === tab;
      el.setAttribute('aria-selected', on);
      el.className = `px-3 py-2 rounded-xl text-xs transition flex items-center gap-1.5 ${on ? 'font-bold bg-brand text-white shadow-md shadow-brand/25' : 'font-semibold text-slate-300 hover:text-white bg-[#0c233f] border border-[#14355f]'}`;
    });
    renderAdmin();
  }

  /* ------------------------------------------------------------- submit form */
  function requireSignIn(next) {
    const user = FH.auth ? FH.auth.getUser() : null;
    const token = FH.auth ? FH.auth.getToken() : null;
    if (user && token) return user;
    if (FH.auth) FH.auth.openAuthModal(next, t('signInPrompt'));
    return null;
  }

  const spotAreaOf = spot => (spot && (spot.address || spot.area)) || t('dhaka');

  function slotHint(size) {
    const live = liveAds.filter(a => a.blockSize === size).length;
    const free = LIMITS[size] - live;
    if (free > 0) return { text: t('slotsFree', { n: num(free) }), full: false };
    const waiting = (serverMode && !isAdmin && serverQueueCounts) ? (serverQueueCounts[size] || 0) : queuedAds.filter(q => q.blockSize === size).length;
    return { text: t('slotsFull', { n: num(waiting) }), full: true };
  }

  function openSubmitModal() {
    const user = requireSignIn(() => FH.adWall.openSubmitModal());
    if (!user) return;
    const modal = document.querySelector('#modal');
    if (!modal) return;

    const spots = (FH.store && FH.store.S && FH.store.S.spots) ? FH.store.S.spots : [];
    const firstSpot = spots[0] || null;
    const inputCls = 'w-full bg-[#0c233f] border border-[#14355f] rounded-xl px-3 py-2.5 text-white text-sm focus:outline-none focus:border-brand';
    const labelCls = 'block font-bold text-slate-200 mb-1';
    const sizeCard = (val, name, desc) => {
      const h = slotHint(val);
      return `
        <label class="cursor-pointer">
          <input type="radio" name="blockSize" value="${val}" class="peer sr-only" ${val === '1x1' ? 'checked' : ''}>
          <div class="ad-choice border border-[#14355f] peer-checked:border-brand peer-checked:bg-brand/10 p-2.5 rounded-xl transition text-center space-y-0.5">
            <div class="font-bold text-white text-sm">${esc(name)}</div>
            <div class="text-xs text-slate-400">${esc(desc)}</div>
            <div class="text-[11px] font-bold ${h.full ? 'text-amber-400' : 'text-emerald-400'}">${esc(h.text)}</div>
          </div>
        </label>`;
    };

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.innerHTML = `
      <div class="ad-modal-panel bg-[#07192f] border border-[#1b3d6a] w-full max-w-4xl max-h-[92dvh] rounded-2xl shadow-2xl overflow-hidden flex flex-col z-[2100]" role="dialog" aria-modal="true" aria-label="${esc(t('formTitle'))}">
        <div class="px-4 md:px-5 py-3 border-b border-[#14355f] flex items-center justify-between gap-3 bg-[#0c233f]">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-8 h-8 rounded-xl bg-brand text-white flex items-center justify-center font-black shrink-0"><i class="fa-solid fa-bullhorn text-sm" aria-hidden="true"></i></div>
            <div class="min-w-0">
              <h3 class="text-base font-black text-white leading-tight">${esc(t('formTitle'))}</h3>
              <p class="text-xs text-slate-400 truncate">${esc(t('postingAs'))} <span class="text-brand font-semibold">${esc(user.email)}</span></p>
            </div>
          </div>
          <button type="button" class="text-slate-400 hover:text-white text-3xl leading-none w-11 h-11 shrink-0" data-adw="close-modal" aria-label="${esc(t('close'))}">&times;</button>
        </div>

        <div class="flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar">
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form id="adSubmitForm" class="lg:col-span-7 space-y-4 text-sm" novalidate>
              <div>
                <label class="${labelCls}" for="formSpotSelect">${esc(t('selSpot'))}</label>
                <select id="formSpotSelect" class="${inputCls}">
                  <option value="__custom__" ${firstSpot ? '' : 'selected'}>${esc(t('customSpot'))}</option>
                  ${spots.map((s, i) => `<option value="${esc(s.id)}" ${i === 0 ? 'selected' : ''}>${esc(s.name)} (${esc(s.type)})</option>`).join('')}
                </select>
              </div>

              <div id="formCustomSpotFields" class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div><label class="${labelCls}" for="formCustomName">${esc(t('vendorName'))}</label><input type="text" id="formCustomName" maxlength="80" placeholder="${esc(t('vendorNamePh'))}" class="${inputCls}"></div>
                <div><label class="${labelCls}" for="formCustomArea">${esc(t('vendorArea'))}</label><input type="text" id="formCustomArea" maxlength="80" placeholder="${esc(t('vendorAreaPh'))}" class="${inputCls}"></div>
              </div>

              <fieldset>
                <legend class="${labelCls} mb-1.5">${esc(t('chooseSize'))}</legend>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  ${sizeCard('1x1', t('sizeSquare'), t('sizeSquareD'))}${sizeCard('2x1', t('sizeWide'), t('sizeWideD'))}${sizeCard('1x2', t('sizeTall'), t('sizeTallD'))}${sizeCard('2x2', t('sizeHero'), t('sizeHeroD'))}
                </div>
              </fieldset>

              <div>
                <label class="${labelCls}" for="formCategory">${esc(t('offerCat'))}</label>
                <select id="formCategory" class="${inputCls}">${CATEGORIES.map(c => `<option value="${esc(c)}">${esc(catLabel(c))}</option>`).join('')}</select>
              </div>

              <fieldset>
                <legend class="${labelCls} mb-1.5">${esc(t('presets'))}</legend>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  ${PRESETS.map((p, i) => `
                    <label class="cursor-pointer">
                      <input type="radio" name="preset" value="${p.id}" class="peer sr-only" ${i === 0 ? 'checked' : ''}>
                      <div class="ad-choice border border-[#14355f] peer-checked:border-brand peer-checked:ring-1 peer-checked:ring-brand p-2 rounded-xl transition flex items-center gap-2 bg-[#0c233f]">
                        <span class="w-7 h-7 rounded-md bg-gradient-to-br ${p.sampleBg} flex items-center justify-center text-white text-xs shrink-0"><i class="fa-solid ${p.icon}" aria-hidden="true"></i></span>
                        <span class="min-w-0"><span class="block font-bold text-white text-xs truncate">${esc(presetName(p))}</span><span class="block text-[11px] text-slate-400 truncate">${esc(p.desc)}</span></span>
                      </div>
                    </label>`).join('')}
                </div>
              </fieldset>

              <div><label class="${labelCls}" for="formHeadline">${esc(t('headline'))}</label><input type="text" id="formHeadline" required maxlength="60" placeholder="${esc(t('headlinePh'))}" class="${inputCls}"></div>
              <div><label class="${labelCls}" for="formSubtext">${esc(t('subtext'))}</label><textarea id="formSubtext" rows="2" maxlength="150" placeholder="${esc(t('subtextPh'))}" class="${inputCls}"></textarea></div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label class="${labelCls}" for="formHighlightTag">${esc(t('tagLabel'))}</label>
                  <input type="text" id="formHighlightTag" maxlength="20" placeholder="${esc(t('tagPh'))}" value="50% OFF" class="${inputCls}">
                  <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
                    ${['30% OFF', 'BOGO', 'COMBO ৳199', 'HOT DEAL'].map(tag => `<button type="button" data-adw="tag" data-tag="${esc(tag)}" class="ad-chip text-xs px-2.5 py-1.5 rounded-lg border border-[#14355f] text-slate-300 hover:text-brand hover:border-brand transition">${esc(tag)}</button>`).join('')}
                  </div>
                </div>
                <div><label class="${labelCls}" for="formPromoCode">${esc(t('promoLabel'))}</label><input type="text" id="formPromoCode" maxlength="20" placeholder="${esc(t('promoPh'))}" class="${inputCls} uppercase font-mono"></div>
              </div>
            </form>

            <div id="adPreviewPanel" class="hidden lg:block lg:col-span-5 bg-[#0c233f] border border-[#14355f] rounded-2xl p-4 lg:sticky lg:top-0 space-y-3">
              <div class="flex items-center justify-between text-xs pb-2 border-b border-[#14355f]">
                <span class="font-extrabold text-white flex items-center gap-1.5"><i class="fa-solid fa-eye text-brand" aria-hidden="true"></i> ${esc(t('livePreview'))}</span>
                <span class="text-[11px] text-slate-400">${esc(t('previewNote'))}</span>
              </div>
              <div class="min-h-[240px] flex items-center justify-center bg-[#07192f] border border-[#14355f] rounded-xl p-3">
                <div id="livePreviewContainer" class="ad-preview-wrapper preview-size-1x1" inert></div>
              </div>
              <div class="text-xs text-slate-400 bg-[#07192f] p-2.5 rounded-xl border border-[#14355f] space-y-1">
                <div class="font-bold text-slate-200 flex items-center gap-1.5"><i class="fa-solid fa-clock-rotate-left text-amber-400" aria-hidden="true"></i> ${esc(t('rule24'))}</div>
                <p>${esc(t('rule24Body'))}</p>
              </div>
            </div>
          </div>
        </div>

        <div class="px-4 md:px-5 py-3 border-t border-[#14355f] bg-[#0c233f] flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs font-bold ${autoApproveSetting ? 'text-emerald-400' : 'text-amber-400'} hidden sm:block">
            <i class="fa-solid ${autoApproveSetting ? 'fa-bolt' : 'fa-shield-halved'}" aria-hidden="true"></i> ${esc(t(autoApproveSetting ? 'instant' : 'moderated'))}
          </div>
          <div class="flex items-center gap-2 ml-auto">
            <button type="button" data-adw="preview-toggle" class="lg:hidden px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-200 bg-[#07192f] border border-[#14355f]"><i class="fa-solid fa-eye mr-1" aria-hidden="true"></i><span data-preview-label>${esc(t('preview'))}</span></button>
            <button type="button" class="px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-300 hover:text-white bg-[#07192f] border border-[#14355f] transition" data-adw="close-modal">${esc(t('cancel'))}</button>
            <button type="submit" form="adSubmitForm" id="adSubmitBtn" class="px-4 py-2.5 rounded-xl text-sm font-bold bg-brand hover:bg-brand-hover text-white shadow-lg shadow-brand/30 transition flex items-center gap-1.5 active:scale-95"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> <span>${esc(t('submit'))}</span></button>
          </div>
        </div>
      </div>`;

    const form = modal.querySelector('#adSubmitForm');
    const spotSel = modal.querySelector('#formSpotSelect');
    const customFields = modal.querySelector('#formCustomSpotFields');
    const headline = modal.querySelector('#formHeadline');
    const subtext = modal.querySelector('#formSubtext');
    let autoHeadline = true; // keep the suggested headline in step with the chosen spot until the user types

    form.addEventListener('submit', e => { e.preventDefault(); handleFormSubmit(); });
    form.addEventListener('input', updateLivePreview);
    form.addEventListener('change', updateLivePreview);
    headline.addEventListener('input', () => { autoHeadline = false; });

    const syncSpot = () => {
      const custom = spotSel.value === '__custom__';
      customFields.classList.toggle('hidden', !custom);
      if (autoHeadline) {
        const spot = custom ? null : (FH.store && FH.store.get ? FH.store.get(spotSel.value) : null);
        headline.value = spot ? (lang() === 'bn' ? `${spot.name}-এ বিশেষ ছাড়` : `Special Discount at ${spot.name}`) : '';
      }
      updateLivePreview();
    };
    spotSel.addEventListener('change', syncSpot);
    if (!subtext.value && firstSpot) subtext.value = lang() === 'bn' ? 'সতেজ, খাঁটি স্ট্রিট ফুডের কম্বো। ২৪ ঘণ্টার সীমিত অফার!' : 'Enjoy freshly prepared authentic street food combos. Limited time 24h offer!';
    syncSpot();
  }

  function readSpot() {
    const sel = document.querySelector('#formSpotSelect')?.value;
    if (sel === '__custom__' || !sel) {
      return {
        spotId: null,
        spotName: document.querySelector('#formCustomName')?.value?.trim() || '',
        spotArea: document.querySelector('#formCustomArea')?.value?.trim() || t('dhaka')
      };
    }
    const spot = FH.store && FH.store.get ? FH.store.get(sel) : null;
    return { spotId: sel, spotName: spot ? spot.name : '', spotArea: spotAreaOf(spot) };
  }

  function updateLivePreview() {
    const box = document.querySelector('#livePreviewContainer');
    if (!box) return;
    const val = (sel, d) => document.querySelector(sel)?.value || d;
    const blockSize = document.querySelector('input[name="blockSize"]:checked')?.value || '1x1';
    const s = readSpot();
    box.className = `ad-preview-wrapper preview-size-${blockSize}`;
    box.innerHTML = renderAdCard({
      id: 'preview', spotId: s.spotId, spotName: s.spotName || t('vendorName'), spotArea: s.spotArea, blockSize,
      category: val('#formCategory', CATEGORIES[0]),
      preset: document.querySelector('input[name="preset"]:checked')?.value || 'fire',
      headline: val('#formHeadline', t('headlinePh')),
      subtext: val('#formSubtext', t('subtextPh')),
      highlightTag: val('#formHighlightTag', 'OFFER'),
      promoCode: val('#formPromoCode', '').toUpperCase(),
      expiresAt: Date.now() + TTL
    }, { preview: true });
  }

  function togglePreviewSheet() {
    const panel = document.querySelector('#adPreviewPanel');
    if (!panel) return;
    const open = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !open);
    panel.classList.toggle('ad-preview-sheet', open);
    const lbl = document.querySelector('[data-preview-label]');
    if (lbl) lbl.textContent = t(open ? 'hidePreview' : 'preview');
    if (open) updateLivePreview();
  }

  async function handleFormSubmit() {
    const user = requireSignIn(() => FH.adWall.openSubmitModal());
    if (!user) { toast(t('needSignIn')); return; }

    const val = sel => document.querySelector(sel)?.value?.trim() || '';
    const headline = val('#formHeadline');
    const spot = readSpot();
    if (!headline) { toast(t('needHeadline')); document.querySelector('#formHeadline')?.focus(); return; }
    if (!spot.spotName) { toast(t('needName')); document.querySelector('#formCustomName')?.focus(); return; }

    const blockSize = document.querySelector('input[name="blockSize"]:checked')?.value || '1x1';
    const now = Date.now();
    const newAd = {
      id: 'ad-' + now + '-' + Math.random().toString(36).slice(2, 8),
      spotId: spot.spotId, spotName: spot.spotName, spotArea: spot.spotArea,
      blockSize,
      category: val('#formCategory') || CATEGORIES[0],
      preset: document.querySelector('input[name="preset"]:checked')?.value || 'fire',
      headline, subtext: val('#formSubtext'),
      highlightTag: val('#formHighlightTag') || 'OFFER',
      promoCode: val('#formPromoCode').toUpperCase() || null,
      creatorEmail: user.email, submittedAt: now, approvedAt: null, queuedAt: null, expiresAt: null
    };

    const btn = document.querySelector('#adSubmitBtn');
    if (btn) { btn.disabled = true; btn.classList.add('opacity-60'); btn.querySelector('span').textContent = t('submitting'); }

    if (serverMode) {
      try {
        const saved = await FH.db.createAd(newAd); // server decides LIVE / QUEUED / PENDING
        await syncRemoteAds();
        announcePlacement(saved && saved.status, blockSize, saved);
        FH.closeModal();
        openMyAds();
      } catch (e) {
        toast(t('postFailed', { err: e.message }));
        if (btn) { btn.disabled = false; btn.classList.remove('opacity-60'); btn.querySelector('span').textContent = t('submit'); }
      }
      return;
    }

    // Offline demo mode: placement is decided locally.
    if (autoApproveSetting) {
      newAd.approvedAt = now;
      if (liveAds.filter(a => a.blockSize === blockSize).length < LIMITS[blockSize]) {
        newAd.status = 'LIVE'; newAd.expiresAt = now + TTL; liveAds.push(newAd);
      } else {
        newAd.status = 'QUEUED'; newAd.queuedAt = now; queuedAds.push(newAd);
      }
    } else {
      newAd.status = 'PENDING_APPROVAL';
      pendingAds.push(newAd);
    }
    saveState();
    announcePlacement(newAd.status, blockSize, null);
    FH.closeModal();
    renderAll();
    openMyAds();
  }

  function announcePlacement(status, size, saved) {
    if (status === 'LIVE') toast(t('postedLive'));
    else if (status === 'QUEUED') toast(t('postedQueued', { size, pos: (saved && saved.queuePosition) || queuedAds.filter(q => q.blockSize === size).length }));
    else toast(t('postedPending'));
  }

  /* ------------------------------------------------------------------ My Ads */
  async function openMyAds() {
    const user = requireSignIn(() => FH.adWall.openMyAds());
    if (!user) return;
    const modal = document.querySelector('#modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    modal.classList.add('flex');

    let mine = [];
    try {
      if (serverMode && FH.db.listMyAds) {
        mine = (await FH.db.listMyAds()).ads || [];
      } else {
        const email = (user.email || '').toLowerCase();
        mine = [...liveAds, ...queuedAds, ...pendingAds].filter(a => (a.creatorEmail || '').toLowerCase() === email);
        mine.forEach(a => { if (a.status === 'QUEUED') a.queuePosition = queuedAds.filter(q => q.blockSize === a.blockSize).indexOf(a) + 1; });
      }
    } catch (e) {
      mine = [];
    }

    const chip = ad => {
      const map = {
        LIVE: ['stLive', 'bg-emerald-950 border-emerald-500/50 text-emerald-300'],
        QUEUED: ['stQueued', 'bg-sky-950 border-sky-500/50 text-sky-300'],
        PENDING_APPROVAL: ['stPending', 'bg-amber-950 border-amber-500/50 text-amber-300'],
        EXPIRED: ['stExpired', 'bg-slate-800 border-slate-500/50 text-slate-300'],
        REJECTED: ['stRejected', 'bg-rose-950 border-rose-500/50 text-rose-300'],
        REMOVED: ['stRemoved', 'bg-slate-800 border-slate-500/50 text-slate-300']
      };
      const [k, c] = map[ad.status] || ['stExpired', map.EXPIRED[1]];
      return `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full border ${c}">${esc(t(k))}</span>`;
    };
    const detail = ad => {
      if (ad.status === 'LIVE') return `<span class="font-mono" data-my-timer-id="${esc(ad.id)}">${esc(t('timeLeft', { t: formatCountdown(Math.max(0, (ad.expiresAt || 0) - Date.now())) }))}</span>`;
      if (ad.status === 'QUEUED') return esc(t('queuePos', { n: num(ad.queuePosition || 1), size: sizeName(ad.blockSize) }));
      return esc(t('submittedAt', { t: new Date(ad.submittedAt).toLocaleString() }));
    };

    modal.innerHTML = `
      <div class="ad-modal-panel bg-[#07192f] border border-[#1b3d6a] w-full max-w-xl max-h-[88dvh] rounded-2xl shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-modal="true" aria-label="${esc(t('myAdsTitle'))}">
        <div class="px-4 py-3 border-b border-[#14355f] flex items-center justify-between bg-[#0c233f]">
          <h3 class="text-base font-black text-white flex items-center gap-2"><i class="fa-solid fa-rectangle-ad text-brand" aria-hidden="true"></i> ${esc(t('myAdsTitle'))}</h3>
          <button type="button" class="text-slate-400 hover:text-white text-3xl leading-none w-11 h-11" data-adw="close-modal" aria-label="${esc(t('close'))}">&times;</button>
        </div>
        <div class="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
          ${!mine.length ? `<p class="text-sm text-slate-400 text-center py-8">${esc(t('myAdsEmpty'))}</p>` : mine.map(ad => `
            <div class="bg-[#0c233f] border border-[#14355f] rounded-xl p-3 space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0"><div class="text-sm font-bold text-white truncate">${esc(ad.headline)}</div><div class="text-xs text-slate-400 truncate">${esc(ad.spotName)} • ${esc(ad.blockSize)} • ${esc(catLabel(ad.category))}</div></div>
                ${chip(ad)}
              </div>
              <div class="flex items-center justify-between gap-2 text-xs text-slate-300">
                <span>${detail(ad)}</span>
                <span class="flex gap-2">
                  ${ad.status === 'LIVE' ? `<button type="button" data-adw="map-ad" data-ad-id="${esc(ad.id)}" class="px-3 py-2 rounded-lg border border-[#14355f] text-slate-200 hover:text-brand hover:border-brand transition"><i class="fa-solid fa-location-dot mr-1" aria-hidden="true"></i>${esc(t('viewShort'))}</button>` : ''}
                  ${ad.status === 'PENDING_APPROVAL' || ad.status === 'QUEUED' ? `<button type="button" data-adw="withdraw" data-ad-id="${esc(ad.id)}" data-headline="${esc(ad.headline)}" class="px-3 py-2 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-950 transition">${esc(t('withdraw'))}</button>` : ''}
                </span>
              </div>
            </div>`).join('')}
        </div>
        <div class="px-4 py-3 border-t border-[#14355f] bg-[#0c233f] flex justify-end gap-2">
          <button type="button" data-adw="close-modal" class="px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-300 bg-[#07192f] border border-[#14355f]">${esc(t('close'))}</button>
          <button type="button" data-adw="post" class="px-4 py-2.5 rounded-xl text-sm font-bold bg-brand text-white"><i class="fa-solid fa-plus-circle mr-1" aria-hidden="true"></i>${esc(t('postAnother'))}</button>
        </div>
      </div>`;
    modal._myAds = mine;
  }

  function withdrawAd(adId, headline) {
    confirmDialog({ title: t('withdrawTitle'), body: t('withdrawBody', { h: headline }), yes: t('withdraw'), no: t('keep') }, async () => {
      try {
        if (serverMode) {
          await FH.db.deleteAd(adId);
          await syncRemoteAds();
        } else {
          takeFrom(pendingAds, adId) || takeFrom(queuedAds, adId);
          saveState();
          renderAll();
        }
        toast(t('withdrawn'));
        openMyAds();
      } catch (e) {
        toast(t('actionFailed', { err: e.message }));
      }
    });
  }

  /* -------------------------------------------------------------- navigation */
  function openPromoWall() { location.hash = '#/promo-wall'; }

  function closePromoWall() {
    if (location.hash === '#/promo-wall' || location.hash === '#promo-wall') location.hash = '';
    else handleRoute();
  }

  function closeAdmin() {
    if (location.hash === '#/admin' || location.hash === '#admin') location.hash = '';
    else location.href = '/';
  }

  function handleRoute() {
    const hash = location.hash;
    const path = location.pathname;
    const isAdminRoute = hash === '#/admin' || hash === '#admin' || path === '/admin' || path.endsWith('/admin');
    const isWall = hash === '#/promo-wall' || hash === '#promo-wall';
    const wall = document.querySelector('#promoWallView');
    const adminEl = document.querySelector('#adminView');

    if (isAdminRoute) {
      if (wall) wall.classList.add('hidden');
      if (adminEl) adminEl.classList.remove('hidden');
      renderAdmin();
      syncRemoteAds();
    } else if (isWall) {
      if (adminEl) adminEl.classList.add('hidden');
      if (wall) wall.classList.remove('hidden');
      renderWall();
      syncRemoteAds();
    } else {
      if (wall) wall.classList.add('hidden');
      if (adminEl) adminEl.classList.add('hidden');
    }
  }

  function viewOnMap(spotId, spotName, spotArea) {
    closePromoWall();
    if (location.hash) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } }
    if (spotId && FH.store) {
      const spot = FH.store.get(spotId);
      if (spot) {
        FH.store.select(spotId);
        if (FH.map && typeof FH.map.focus === 'function') setTimeout(() => FH.map.focus(spot), 250);
        return;
      }
    }
    toast(`${spotName} (${spotArea}) — ${t('roadside')}`);
  }

  function copyCode(code) {
    if (!code) return;
    const done = () => toast(t('copied', { code }));
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, () => toast(t('codeIs', { code })));
    else toast(t('codeIs', { code }));
  }

  /* ------------------------------------------------------ delegated handlers */
  function handleAction(el) {
    const id = el.dataset.adId;
    switch (el.dataset.adw) {
      case 'map': { const ad = findAd(id); if (ad) viewOnMap(ad.spotId, ad.spotName, ad.spotArea); break; }
      case 'map-ad': {
        const ad = ((document.querySelector('#modal') || {})._myAds || []).find(a => a.id === id);
        if (ad) { FH.closeModal(); viewOnMap(ad.spotId, ad.spotName, ad.spotArea); }
        break;
      }
      case 'copy': copyCode(el.dataset.code); break;
      case 'filter': activeFilter = el.dataset.cat; renderWall(); break;
      case 'tag': {
        const input = document.querySelector('#formHighlightTag');
        if (input) { input.value = el.dataset.tag; updateLivePreview(); }
        break;
      }
      case 'preview-toggle': togglePreviewSheet(); break;
      case 'close-modal': FH.closeModal(); break;
      case 'post': openSubmitModal(); break;
      case 'withdraw': withdrawAd(id, el.dataset.headline || ''); break;
      case 'approve': approveAd(id); break;
      case 'reject': rejectAd(id); break;
      case 'expire': forceExpireAd(id); break;
      case 'promote': forcePromoteQueue(id); break;
      case 'remove': deleteFromQueue(id); break;
      case 'admin-signin': if (FH.auth) FH.auth.openAuthModal(() => syncRemoteAds()); break;
      default: break;
    }
  }

  document.addEventListener('click', e => {
    const el = e.target.closest && e.target.closest('[data-adw]');
    if (el) handleAction(el);
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.ad-card-link[data-adw]')) {
      e.preventDefault();
      handleAction(e.target);
    }
  });

  /* -------------------------------------------------- static (HTML) strings */
  function applyStatic() {
    document.querySelectorAll('[data-adt]').forEach(el => { el.textContent = t(el.getAttribute('data-adt')); });
    document.querySelectorAll('[data-adt-title]').forEach(el => {
      const v = t(el.getAttribute('data-adt-title'));
      el.title = v; el.setAttribute('aria-label', v);
    });
  }

  function onLanguageChange() {
    applyStatic();
    renderAll();
    setAdminTab(activeAdminTab);
  }

  /* -------------------------------------------------------------------- init */
  function init() {
    loadState();
    if (FH.i18n && !FH.i18n._adWallHooked) {
      FH.i18n._adWallHooked = true;
      const orig = FH.i18n.apply;
      FH.i18n.apply = function () { const r = orig.apply(this, arguments); try { onLanguageChange(); } catch (e) { /* ignore */ } return r; };
    }
    applyStatic();
    syncRemoteAds();

    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(checkExpirations, 1000);
    setInterval(() => { if (!document.hidden && serverMode) syncRemoteAds(); }, 60000);
    window.addEventListener('focus', () => { if (serverMode) syncRemoteAds(); });

    handleRoute();
    window.addEventListener('hashchange', handleRoute);
    renderWall();
  }

  FH.adWall = {
    init, openPromoWall, closePromoWall, closeAdmin, openSubmitModal, openMyAds,
    updateLivePreview, handleFormSubmit, viewOnMap, copyCode,
    setFilter(cat) { activeFilter = cat; renderWall(); },
    toggleAutoApprove, approveAd, rejectAd, forceExpireAd, forcePromoteQueue, deleteFromQueue,
    setAdminTab, demoAction
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
