#!/usr/bin/env python3
"""
Scrapes the full Duke 2026-27 game-by-game schedule from sports-reference.com.
Outputs data/schedule.json for the site to consume.
Run nightly via GitHub Actions alongside scraper.py.
"""
import requests
from bs4 import BeautifulSoup
import json, re, time
from datetime import datetime

SCHEDULE_URL = "https://www.sports-reference.com/cbb/schools/duke/men/2027-schedule.html"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}


def fetch(url):
    time.sleep(3)
    resp = requests.get(url, headers=HEADERS, timeout=30)
    resp.raise_for_status()
    resp.encoding = 'utf-8'
    html = re.sub(r'<!--\s*(.*?)\s*-->', r'\1', resp.text, flags=re.DOTALL)
    return BeautifulSoup(html, "lxml")


def scrape_schedule(soup):
    table = soup.find("table", id="schedule")
    if not table:
        raise RuntimeError("schedule table not found")

    games = []
    for row in table.find("tbody").find_all("tr"):
        if row.get("class") and "thead" in row.get("class", []):
            continue

        def gs(stat):
            cell = row.find("td", {"data-stat": stat})
            return cell.get_text(strip=True) if cell else ""

        def gs_th(stat):
            cell = row.find("th", {"data-stat": stat})
            return cell.get_text(strip=True) if cell else ""

        date_str = gs_th("date_game") or gs("date_game")
        opp      = gs("opp_name")
        if not date_str or not opp:
            continue

        loc      = gs("game_location")   # '' = home, '@' = away, 'N' = neutral
        result   = gs("game_result")     # 'W', 'L', or ''
        pts      = gs("pts")
        opp_pts  = gs("opp_pts")

        # Ranked opponent — look for rank in opp cell
        opp_cell = row.find("td", {"data-stat": "opp_name"})
        rank = ""
        if opp_cell:
            rank_span = opp_cell.find("span")
            if rank_span:
                rank_text = rank_span.get_text(strip=True).strip("()")
                if rank_text.isdigit():
                    rank = rank_text

        loc_label = "Away" if loc == "@" else ("Neutral" if loc == "N" else "Home")

        # Strip trailing rank suffix already embedded in name, e.g. "Michigan State(5)" → "Michigan State"
        opp_clean = re.sub(r'\(\d+\)$', '', opp).strip()

        game = {
            "date":      date_str,
            "location":  loc_label,
            "opponent":  opp_clean,
            "opp_rank":  rank,
            "result":    result,
            "duke_pts":  int(pts)     if pts.isdigit()     else None,
            "opp_pts":   int(opp_pts) if opp_pts.isdigit() else None,
        }
        games.append(game)
        status = f"{result} {pts}-{opp_pts}" if result else "—"
        print(f"  {date_str} {'@' if loc=='@' else 'N' if loc=='N' else 'vs'} {opp}: {status}")

    return games


def main():
    print("Fetching Duke 2026-27 schedule...")
    soup  = fetch(SCHEDULE_URL)
    games = scrape_schedule(soup)

    wins   = sum(1 for g in games if g["result"] == "W")
    losses = sum(1 for g in games if g["result"] == "L")
    print(f"\nRecord: {wins}-{losses} ({len(games)} games total)")

    out = {
        "last_updated": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
        "wins":   wins,
        "losses": losses,
        "games":  games,
    }

    with open("data/schedule.json", "w") as f:
        json.dump(out, f, indent=2)
    print("Wrote data/schedule.json")


if __name__ == "__main__":
    main()
