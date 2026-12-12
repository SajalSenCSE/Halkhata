/**
 * Common measurement units, suggested in the UI. Shops may type other units
 * (stored as free text, max 20 characters).
 */
export const COMMON_UNITS = [
  { code: 'kg', en: 'KG', bn: 'কেজি' },
  { code: 'g', en: 'Gram', bn: 'গ্রাম' },
  { code: 'litre', en: 'Litre', bn: 'লিটার' },
  { code: 'ml', en: 'ML', bn: 'মিলি' },
  { code: 'piece', en: 'Piece', bn: 'পিস' },
  { code: 'packet', en: 'Packet', bn: 'প্যাকেট' },
  { code: 'dozen', en: 'Dozen', bn: 'ডজন' },
  { code: 'box', en: 'Box', bn: 'বক্স' },
  { code: 'bag', en: 'Bag', bn: 'বস্তা' },
  { code: 'bottle', en: 'Bottle', bn: 'বোতল' },
  { code: 'metre', en: 'Metre', bn: 'মিটার' },
] as const;
