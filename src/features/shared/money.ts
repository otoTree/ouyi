// Monetary values remain decimal strings across API boundaries; compute in cents.
export function cents(value: string) {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  const result = BigInt(whole || "0") * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -result : result;
}
export function decimal(value: bigint) {
  const n = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
}
export function sumMoney(values: string[]) {
  return decimal(values.reduce((s, v) => s + cents(v), 0n));
}
export function currency(amount: string | number) {
  const value = cents(String(amount)),
    n = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}¥${(n / 100n).toLocaleString("zh-CN")}.${String(n % 100n).padStart(2, "0")}`;
}
export function pendingAmount(contract: {
  status: string;
  feeType: string;
  amount: string;
  received: string;
}) {
  if (
    contract.status !== "signed" ||
    contract.feeType === "success_untriggered"
  )
    return "0.00";
  const value = cents(contract.amount) - cents(contract.received);
  return decimal(value > 0n ? value : 0n);
}
