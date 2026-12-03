"""Build 4 synthetic wedding budget .xlsx fixtures for altarego evals.

Each fixture stresses a different parsing edge case. The matching expected JSON
is written to expected.json in the same folder.
"""
from openpyxl import Workbook
from openpyxl.styles import Font
import json
import os

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
BOLD = Font(name='Arial', bold=True)
NORMAL = Font(name='Arial', bold=False)


def new_wb():
    wb = Workbook()
    ws = wb.active
    ws.title = 'Budget'
    ws.column_dimensions['A'].width = 40
    ws.column_dimensions['B'].width = 14
    return wb, ws


def write_row(ws, row, label, amount, bold=False):
    ws.cell(row=row, column=1, value=label).font = BOLD if bold else NORMAL
    if amount is not None:
        c = ws.cell(row=row, column=2, value=amount)
        c.font = BOLD if bold else NORMAL


# ---------------------------------------------------------------
# Fixture 1: Simple happy path
# Bold category headers, each followed by a bold subtotal row.
# No grand total.
# ---------------------------------------------------------------
def build_simple():
    wb, ws = new_wb()
    write_row(ws, 1, 'Category', 'Amount', bold=True)

    # Venue
    write_row(ws, 2, 'Venue', None, bold=True)
    write_row(ws, 3, 'Venue rental', 15000)
    write_row(ws, 4, 'Service fee', 5000)
    write_row(ws, 5, None, 20000, bold=True)  # subtotal

    # Catering
    write_row(ws, 6, 'Catering', None, bold=True)
    write_row(ws, 7, 'Food per guest', 12000)
    write_row(ws, 8, 'Bar package', 4500)
    write_row(ws, 9, None, 16500, bold=True)

    # Photography
    write_row(ws, 10, 'Photography', None, bold=True)
    write_row(ws, 11, 'Photographer day rate', 3500)
    write_row(ws, 12, 'Album', 800)
    write_row(ws, 13, None, 4300, bold=True)

    # Flowers
    write_row(ws, 14, 'Flowers', None, bold=True)
    write_row(ws, 15, 'Bouquets', 900)
    write_row(ws, 16, 'Centerpieces', 2100)
    write_row(ws, 17, None, 3000, bold=True)

    path = os.path.join(OUT_DIR, 'fixture_01_simple.xlsx')
    wb.save(path)
    return {
        'fixture_id': 'fixture_01_simple',
        'drive_file_id': 'REPLACE_AFTER_UPLOAD',
        'notes': 'Happy path. Clean bold category headers, each with a subtotal row.',
        'expected_json': {
            'Venue': 20000,
            'Catering': 16500,
            'Photography': 4300,
            'Flowers': 3000,
        }
    }


# ---------------------------------------------------------------
# Fixture 2: Bold subtotals + an explicit grand total at the end
# The parser should skip the grand total because running-sum >= 80% of it
# when it's encountered.
# ---------------------------------------------------------------
def build_with_grand_total():
    wb, ws = new_wb()
    write_row(ws, 1, 'Category', 'Amount', bold=True)

    write_row(ws, 2, 'Venue', None, bold=True)
    write_row(ws, 3, 'Rental', 25000)
    write_row(ws, 4, None, 25000, bold=True)

    write_row(ws, 5, 'Catering', None, bold=True)
    write_row(ws, 6, 'Dinner', 18000)
    write_row(ws, 7, 'Cocktail hour', 3200)
    write_row(ws, 8, None, 21200, bold=True)

    write_row(ws, 9, 'Music', None, bold=True)
    write_row(ws, 10, 'Band', 6500)
    write_row(ws, 11, 'DJ for afterparty', 1200)
    write_row(ws, 12, None, 7700, bold=True)

    write_row(ws, 13, 'Stationery', None, bold=True)
    write_row(ws, 14, 'Invitations', 900)
    write_row(ws, 15, 'Signage', 400)
    write_row(ws, 16, None, 1300, bold=True)

    # Grand total — parser should skip this
    write_row(ws, 18, 'TOTAL', 55200, bold=True)

    path = os.path.join(OUT_DIR, 'fixture_02_grand_total.xlsx')
    wb.save(path)
    return {
        'fixture_id': 'fixture_02_grand_total',
        'drive_file_id': 'REPLACE_AFTER_UPLOAD',
        'notes': 'Has an explicit grand total row that the parser should skip '
                 '(running sum >= 80% of it by the time it appears).',
        'expected_json': {
            'Venue': 25000,
            'Catering': 21200,
            'Music': 7700,
            'Stationery': 1300,
        }
    }


# ---------------------------------------------------------------
# Fixture 3: Trailing category with no subtotal
# Parser rule: "Trailing categories with no subtotal get €0."
# Tests that the last category doesn't silently absorb a later number.
# ---------------------------------------------------------------
def build_trailing_no_subtotal():
    wb, ws = new_wb()
    write_row(ws, 1, 'Category', 'Amount', bold=True)

    write_row(ws, 2, 'Venue', None, bold=True)
    write_row(ws, 3, 'Rental', 12000)
    write_row(ws, 4, None, 12000, bold=True)

    write_row(ws, 5, 'Catering', None, bold=True)
    write_row(ws, 6, 'Plated dinner', 9500)
    write_row(ws, 7, None, 9500, bold=True)

    write_row(ws, 8, 'Beauty', None, bold=True)
    write_row(ws, 9, 'Hair trial', 200)
    write_row(ws, 10, 'Wedding day hair', 400)
    write_row(ws, 11, 'Makeup', 350)
    write_row(ws, 12, None, 950, bold=True)

    # Trailing category with no line items and no subtotal
    write_row(ws, 13, 'Transportation', None, bold=True)
    # ...nothing follows. Expected: €0.

    path = os.path.join(OUT_DIR, 'fixture_03_trailing_no_subtotal.xlsx')
    wb.save(path)
    return {
        'fixture_id': 'fixture_03_trailing_no_subtotal',
        'drive_file_id': 'REPLACE_AFTER_UPLOAD',
        'notes': 'Final category has no subtotal and no line items. Expected €0 '
                 'per the trailing-category rule.',
        'expected_json': {
            'Venue': 12000,
            'Catering': 9500,
            'Beauty': 950,
            'Transportation': 0,
        }
    }


# ---------------------------------------------------------------
# Fixture 4: Merged sub-categories with common prefix
# Tests rollUpSubCategories_: "Welcome Event Pizza" + "Welcome Event Music"
# should roll up into a single "Welcome Event" category.
# ---------------------------------------------------------------
def build_merged_prefix():
    wb, ws = new_wb()
    write_row(ws, 1, 'Category', 'Amount', bold=True)

    write_row(ws, 2, 'Welcome Event Pizza Party', None, bold=True)
    write_row(ws, 3, 'Pizza catering', 1200)
    write_row(ws, 4, 'Drinks', 400)
    write_row(ws, 5, None, 1600, bold=True)

    write_row(ws, 6, 'Welcome Event Entertainment', None, bold=True)
    write_row(ws, 7, 'DJ', 600)
    write_row(ws, 8, 'Yard games', 200)
    write_row(ws, 9, None, 800, bold=True)

    write_row(ws, 10, 'Welcome Event Decor', None, bold=True)
    write_row(ws, 11, 'String lights', 150)
    write_row(ws, 12, 'Signage', 100)
    write_row(ws, 13, None, 250, bold=True)

    write_row(ws, 14, 'Rehearsal Dinner', None, bold=True)
    write_row(ws, 15, 'Private room', 2500)
    write_row(ws, 16, 'Wine pairing', 800)
    write_row(ws, 17, None, 3300, bold=True)

    path = os.path.join(OUT_DIR, 'fixture_04_merged_prefix.xlsx')
    wb.save(path)
    return {
        'fixture_id': 'fixture_04_merged_prefix',
        'drive_file_id': 'REPLACE_AFTER_UPLOAD',
        'notes': 'Three "Welcome Event *" categories that should roll up via '
                 'rollUpSubCategories_ into one "Welcome Event" = 2650.',
        'expected_json': {
            'Welcome Event': 2650,  # 1600 + 800 + 250
            'Rehearsal Dinner': 3300,
        }
    }


if __name__ == '__main__':
    fixtures = [
        build_simple(),
        build_with_grand_total(),
        build_trailing_no_subtotal(),
        build_merged_prefix(),
    ]

    expected_path = os.path.join(OUT_DIR, 'expected.json')
    with open(expected_path, 'w') as f:
        json.dump(fixtures, f, indent=2)

    print(f'Built {len(fixtures)} fixtures in {OUT_DIR}')
    for fx in fixtures:
        print(f"  - {fx['fixture_id']}: {len(fx['expected_json'])} categories")
