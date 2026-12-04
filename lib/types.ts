export type Retailer = "costco" | "target";

/** One product line on a Costco receipt, with discounts already folded in. */
export interface CostcoLine {
  itemNumber: string;
  name: string;
  qty: number;
  /** Shelf price per unit before any instant savings. */
  unitPrice: number;
  /** Line total before discounts. */
  amount: number;
  /** Instant savings (TPD / coupon) applied to this line at checkout, as a positive number. */
  discount: number;
  /** What you actually paid per unit after discounts. */
  paidUnitPrice: number;
}

export interface CostcoReceipt {
  /** transactionBarcode from Costco; unique per receipt. */
  id: string;
  date: string; // YYYY-MM-DD
  warehouse: string;
  type: "Sales" | "Refund" | string;
  total: number;
  lines: CostcoLine[];
}

export interface TargetPurchase {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  tcin?: string;
  dpci?: string;
  qty: number;
  /** Price paid per unit after any discounts on the receipt. */
  paidUnitPrice: number;
  channel: "store" | "online" | "unknown";
  orderRef?: string;
  addedAt: string;
}

export interface Deal {
  id: string;
  retailer: Retailer;
  name: string;
  itemNumbers: string[];
  /** Price after discount, if the source shows one. */
  salePrice?: number;
  /** Dollar amount off, if the source shows one. */
  savings?: number;
  validFrom?: string; // YYYY-MM-DD
  validTo?: string; // YYYY-MM-DD
  source: string;
  link?: string;
  capturedAt: string;
}

export type Confidence = "confirmed" | "likely" | "check";

export interface Finding {
  id: string;
  retailer: Retailer;
  name: string;
  itemNumber?: string;
  tcin?: string;
  purchaseDate: string;
  receiptRef: string;
  qty: number;
  paidUnitPrice: number;
  newUnitPrice?: number;
  /** Total refund you could ask for across the quantity bought. */
  estimatedRefund: number;
  deadline: string; // last day to claim, YYYY-MM-DD
  confidence: Confidence;
  reason: string;
  evidenceLink?: string;
}

export interface Report {
  generatedAt: string;
  findings: Finding[];
  autoSavings: { name: string; date: string; amount: number }[];
  notes: string[];
  stats: {
    costcoLinesInWindow: number;
    targetItemsInWindow: number;
    dealsConsidered: number;
  };
}
