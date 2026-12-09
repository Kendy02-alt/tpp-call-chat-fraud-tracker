"""Hold screening for TikTok Shop orders (read-only analysis).

Reads a TikTok Seller Center "All orders" CSV export and flags, for each order ID
you pass in, two fraud/abuse patterns used on the HOLD MONITORING tab:

  * MC  - multiple checkout: another order by the same buyer within 24 hours
          (same Buyer Username, or same Recipient + Phone #).
  * QLP - quantity-limit breach: the same buyer bought more than 3 units of the
          same Seller SKU across 2+ non-canceled orders within 30 days.

Nothing is written back to TikTok or the sheet. Output is printed and, with
--json, saved for pasting into the tracker.

Usage:
    python hold_screening.py export.csv --ids 5876...945 5876...871
    python hold_screening.py export.csv --ids-file hold_ids.txt --json screen.json

Keep exports out of this repository: they contain customer names and phone numbers.
"""
import argparse
import csv
import datetime as dt
import json
from collections import defaultdict

TIME_FMT = "%m/%d/%Y %I:%M:%S %p"
QLP_MAX_UNITS = 3
MC_WINDOW = dt.timedelta(hours=24)
QLP_WINDOW = dt.timedelta(days=30)


def load_orders(path):
    with open(path, encoding="utf-8-sig") as f:
        reader = csv.reader(f)
        header = next(reader)
        col = {c: i for i, c in enumerate(header)}
        orders = {}
        for r in reader:
            if not r or not r[0].strip().isdigit():
                continue  # skips the description row TikTok puts under the header
            o = orders.setdefault(r[0], {
                "id": r[0],
                "user": r[col["Buyer Username"]].strip(),
                "name": r[col["Recipient"]].strip(),
                "phone": r[col["Phone #"]].strip(),
                "time": dt.datetime.strptime(r[col["Created Time"]].strip(), TIME_FMT),
                "status": r[col["Order Substatus"]].strip(),
                "sku": defaultdict(int),
            })
            o["sku"][r[col["Seller SKU"]].strip()] += int(r[col["Quantity"]] or 0)
    return orders


def same_buyer(a, b):
    if a["user"] and a["user"] == b["user"]:
        return True
    return bool(a["name"] and a["phone"] and a["name"] == b["name"] and a["phone"] == b["phone"])


def screen(order, orders):
    mc = [x["id"] for x in orders.values()
          if x["id"] != order["id"] and same_buyer(order, x) and abs(x["time"] - order["time"]) <= MC_WINDOW]
    qlp = []
    if order["status"] != "Canceled":
        for sku in order["sku"]:
            group = [x for x in orders.values()
                     if same_buyer(order, x) and x["status"] != "Canceled"
                     and dt.timedelta(0) <= order["time"] - x["time"] <= QLP_WINDOW and sku in x["sku"]]
            units = sum(x["sku"][sku] for x in group)
            if units > QLP_MAX_UNITS and len(group) > 1:
                qlp.append({"sku": sku, "units": units, "orders": len(group)})
    return {"mc": mc, "qlp": qlp}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("export", help="TikTok Seller Center 'All orders' CSV export")
    ap.add_argument("--ids", nargs="*", default=[], help="order IDs to screen")
    ap.add_argument("--ids-file", help="text file with one order ID per line")
    ap.add_argument("--json", help="save results to this JSON file")
    args = ap.parse_args()

    ids = list(args.ids)
    if args.ids_file:
        with open(args.ids_file, encoding="utf-8") as f:
            ids += [line.strip() for line in f if line.strip()]
    orders = load_orders(args.export)

    results = {}
    for oid in ids:
        o = orders.get(oid)
        results[oid] = screen(o, orders) if o else {"missing": True}
        res = results[oid]
        if res.get("missing"):
            print(f"{oid}: not in export")
        elif res["mc"] or res["qlp"]:
            print(f"{oid}: MC={res['mc']} QLP={res['qlp']}")
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2)


if __name__ == "__main__":
    main()
