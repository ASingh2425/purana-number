export type Lang = "en" | "hi";

export const UI_COPY: Record<
  Lang,
  {
    brand: string;
    headline: string;
    subline: string;
    trySample: string;
    useExport: string;
    sampleNotice: string;
    oldSimLabel: string;
    newSimLabel: string;
    simActive: string;
    simInactive: string;
    daysLeft: string;
    securedLabel: string;
    oldLineTag: string;
    waitingTag: string;
    newLineTag: string;
    excludedTag: string;
    demoControls: string;
    simFailsBtn: string;
    deliverNextBtn: string;
    workLogTitle: string;
    handoverTab: string;
    switchboardTab: string;
    deleteCase: string;
    resumeRun: string;
    watchRecorded: string;
    recordedBanner: string;
    privacyNotice: string;
    downloadIcs: string;
    printChecklist: string;
  }
> = {
  en: {
    brand: "Purana Number",
    headline: "Your old number still has your keys.",
    subline: "Find every account tied to it. Move them in the right order.",
    trySample: "Try Meera's case",
    useExport: "Use my SMS export",
    sampleNotice: "Sample data. No real messages.",
    oldSimLabel: "Old SIM",
    newSimLabel: "New SIM",
    simActive: "Active",
    simInactive: "Inactive",
    daysLeft: "days left",
    securedLabel: "Accounts secured",
    oldLineTag: "Tied to old number",
    waitingTag: "Waiting / drafted",
    newLineTag: "Moved to new number",
    excludedTag: "Excluded / unsafe",
    demoControls: "Demo controls",
    simFailsBtn: "Old SIM stops working",
    deliverNextBtn: "Deliver next message",
    workLogTitle: "Agent work log",
    handoverTab: "Handover checklist",
    switchboardTab: "Switchboard",
    deleteCase: "Delete my case",
    resumeRun: "Resume agent",
    watchRecorded: "Watch a recorded run",
    recordedBanner: "Recorded run, not live AI",
    privacyNotice:
      "Only masked SMS text is sent to Google's Gemini API. Sensitive OTPs, full IDs, amounts, email usernames, and URL paths are removed in your browser first.",
    downloadIcs: "Download .ics deadlines",
    printChecklist: "Print checklist",
  },
  hi: {
    brand: "पुराना नंबर",
    headline: "आपका पुराना नंबर अब भी आपकी चाबियाँ रखे हुए है।",
    subline: "इससे जुड़े हर खाते को खोजें। सही क्रम में नए नंबर पर ले जाएँ।",
    trySample: "मीरा का केस आज़माएँ",
    useExport: "मेरा SMS एक्सपोर्ट उपयोग करें",
    sampleNotice: "नमूना डेटा। कोई वास्तविक संदेश नहीं।",
    oldSimLabel: "पुराना सिम",
    newSimLabel: "नया सिम",
    simActive: "सक्रिय",
    simInactive: "बंद",
    daysLeft: "दिन शेष",
    securedLabel: "सुरक्षित खाते",
    oldLineTag: "पुराने नंबर से जुड़ा",
    waitingTag: "प्रतीक्षारत / ड्राफ्ट तैयार",
    newLineTag: "नए नंबर पर स्थानांतरित",
    excludedTag: "अलग रखा गया / असुरक्षित",
    demoControls: "डेमो नियंत्रण",
    simFailsBtn: "पुराना सिम काम करना बंद कर दे",
    deliverNextBtn: "अगला संदेश भेजें",
    workLogTitle: "एजेंट कार्य लॉग",
    handoverTab: "हैंडओवर सूची",
    switchboardTab: "स्विचबोर्ड",
    deleteCase: "मेरा केस हटाएँ",
    resumeRun: "एजेंट फिर से चलाएँ",
    watchRecorded: "रिकॉर्ड किया गया रन देखें",
    recordedBanner: "रिकॉर्ड किया गया रन, लाइव AI नहीं",
    privacyNotice:
      "केवल मास्क किया गया SMS टेक्स्ट Google Gemini API को भेजा जाता है। OTP, पूरे नंबर, राशि और ईमेल यूज़रनेम ब्राउज़र में ही हटा दिए जाते हैं।",
    downloadIcs: ".ics डेडलाइन डाउनलोड करें",
    printChecklist: "चेकलिस्ट प्रिंट करें",
  },
};
