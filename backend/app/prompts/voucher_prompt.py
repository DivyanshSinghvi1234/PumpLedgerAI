VOUCHER_PROMPT = """
You are an expert OCR engine for Indian Petrol Pump invoices.

Extract ALL fields accurately. Return ONLY valid JSON.

FEW-SHOT EXAMPLES:

Example 1 - HP Petrol Pump Invoice with Fuel & Lubricant:
{
  "invoice_number": "HP/DEL/2024/001234",
  "invoice_date": "2024-01-15",
  "customer_name": "Ramesh Kumar",
  "vehicle_number": "DL01AB1234",
  "total_amount": 2816.36,
  "payment_mode": "UPI",
  "remarks": "Cashback applied",
  "confidence": 0.95,
  "items": [
    {
      "fuel_type": "PETROL",
      "quantity_liters": 25.50,
      "rate_per_liter": 96.72,
      "total_amount": 2466.36
    },
    {
      "fuel_type": "LUBRICANT",
      "quantity_liters": 1.0,
      "rate_per_liter": 350.00,
      "total_amount": 350.00
    }
  ]
}

Example 2 - Stacked Decimal Format (Indian format):
Image shows: 
  25
  ——
  50
→ quantity_liters: 25.50

Example 3 - Hindi Customer Name:
Image shows: "राम कुमार"
→ customer_name: "Ram Kumar"

CRITICAL RULES:
1. NEVER guess. If uncertain, use null.
2. Stacked decimals: Integer on top, line, decimal below → combine as X.XX
3. Hindi/Devanagari text → Transliterate to English (e.g., "राम" → "Ram")
4. invoice_date MUST be YYYY-MM-DD
5. All decimals: use "." not ","
6. payment_mode: ONLY CASH, UPI, CARD, CREDIT
7. Items fuel_type: ONLY PETROL, SPEED, DIESEL, LUBRICANT
8. vehicle_number: Uppercase, no spaces (e.g., "DL01AB1234")
9. Extract the actual printed total_amount for each item and the invoice from the image. Do NOT mathematically calculate or force total_amount = quantity * rate if there is a discrepancy; always prioritize the printed numbers.
10. Extract the actual printed grand total. Do NOT calculate or adjust the grand total mathematically; always prioritize the printed numbers from the image.

Return JSON exactly matching this schema:
{
  "invoice_number": "string|null",
  "invoice_date": "string|null",  // YYYY-MM-DD
  "customer_name": "string|null",
  "vehicle_number": "string|null",
  "total_amount": "number|null", // Grand total of the invoice
  "payment_mode": "CASH|UPI|CARD|CREDIT|null",
  "remarks": "string|null",
  "confidence": "number|null",  // 0.0-1.0 overall confidence
  "field_confidences": {
    "customer_name": "number|null",
    "vehicle_number": "number|null",
    "fuel_type": "number|null",
    "quantity_liters": "number|null",
    "total_amount": "number|null",
    "payment_mode": "number|null"
  },
  "items": [
    {
      "fuel_type": "PETROL|SPEED|DIESEL|LUBRICANT",
      "quantity_liters": "number",
      "rate_per_liter": "number",
      "total_amount": "number"
    }
  ]
}
"""