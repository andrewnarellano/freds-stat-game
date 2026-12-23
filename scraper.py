#!/usr/bin/env python3
import requests
from bs4 import BeautifulSoup
import json
import time
import re
from datetime import datetime

BASE_URL = "https://www.sports-reference.com"
DUKE_URL = f"{BASE_URL}/cbb/schools/duke/men/2027.html"
UNC_URL = f"{BASE_URL}/cbb/schools/north-carolina/men/2027.html"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}

# Maps display names to data keys; also used for fuzzy matching
TRACKED_PLAYERS = {
    "John Blackwell":        "john_blackwell",
    "Dame Sarr":             "dame_sarr",
    "Deron Rippey":          "deron_rippey",
    "Joaquim Boumtje":       "joaquim_boumtje",
    "Patrick Ngongba":       "patrick_ngongba",
    "Caleb Foster":          "caleb_foster",
    "Cayden Boozer":         "cayden_boozer",
    "Cameron Williams":      "cameron_williams",
    "Drew Scharnowski":      "drew_scharnowski",
    "Jacob Theodosiou":      "jacob_theodosiou",
    "Sebastian Wilkins":     "sebastian_wilkins",
    "Maxime Meyer":          "maxime_meyer",
    "Bryson Howard":         "bryson_howard",
}

FRESHMEN_KEYS = ["deron_rippey", "maxime_meyer", "bryson_howard", "cameron_williams"]
FRESHMEN_DISPLAY = {
    "deron_rippey":    "Deron Rippey",
    "maxime_meyer":    "Maxime Meyer",
    "bryson_howard":   "Bryson Howard",
    "cameron_williams":"Cameron Williams",
}


def fetch(url, delay=3):
    time.sleep(delay)
    resp = requests.get(url, headers=HEADERS, timeout=30)
    resp.raise_for_status()
    # sports-reference sometimes serves HTML inside comments for certain tables
    html = resp.text
    # Uncomment HTML comments that wrap tables
    html = re.sub(r'<!--\s*(.*?)\s*-->', r'\1', html, flags=re.DOTALL)
    return BeautifulSoup(html, "lxml")


def to_float(val):
    if val is None:
        return None
    s = str(val).strip()
    if s in ('', '-', 'N/A'):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def to_int(val):
    f = to_float(val)
    return int(f) if f is not None else None


def match_player(name):
    name_lower = name.lower().strip()
    for tracked, key in TRACKED_PLAYERS.items():
        t_lower = tracked.lower()
        if t_lower in name_lower or name_lower in t_lower:
            return key, tracked
    return None, None


def scrape_player_stats(soup):
    players = {}
    table = soup.find("table", id="per_game")
    if not table:
        print("  WARNING: per_game table not found")
        return players

    for row in table.find("tbody").find_all("tr"):
        if row.get("class") and "thead" in row.get("class", []):
            continue
        name_cell = row.find("td", {"data-stat": "player"})
        if not name_cell:
            continue
        raw_name = name_cell.get_text(strip=True)
        player_key, display_name = match_player(raw_name)
        if not player_key:
            continue

        def gs(stat):
            cell = row.find("td", {"data-stat": stat})
            return cell.get_text(strip=True) if cell else None

        g = to_int(gs("g")) or 0
        mp_pg = to_float(gs("mp"))
        total_mp = round(mp_pg * g) if mp_pg and g else None
        fga_pg = to_float(gs("fga"))

        link_tag = name_cell.find("a")
        player_link = link_tag["href"] if link_tag else None

        players[player_key] = {
            "name":        display_name,
            "g":           g,
            "total_mp":    total_mp,
            "ppg":         to_float(gs("pts")),
            "rpg":         to_float(gs("trb")),
            "apg":         to_float(gs("ast")),
            "bpg":         to_float(gs("blk")),
            "spg":         to_float(gs("stl")),
            "fg_pct":      to_float(gs("fg_pct")),
            "fg3_pct":     to_float(gs("fg3_pct")),
            "fga_pg":      fga_pg,
            "_link":       player_link,
        }
        print(f"  Found: {display_name} — {g}g, {gs('pts')} ppg")

    return players


def scrape_schedule(soup, team="duke"):
    schedule = soup.find("table", id="schedule")
    if not schedule:
        print("  WARNING: schedule table not found")
        return {}

    wins = road_wins = games_100 = total_losses = 0
    unc_games = []

    for row in schedule.find("tbody").find_all("tr"):
        if row.get("class") and "thead" in row.get("class", []):
            continue

        def gs(stat):
            cell = row.find("td", {"data-stat": stat})
            return cell.get_text(strip=True) if cell else None

        result = gs("game_result")
        if not result or result not in ("W", "L"):
            continue

        pts = to_int(gs("pts"))
        opp_pts = to_int(gs("opp_pts"))

        loc_cell = row.find("td", {"data-stat": "game_location"})
        is_away = loc_cell and "@" in loc_cell.get_text()

        opp_cell = row.find("td", {"data-stat": "opp_id"})
        opp_link_tag = opp_cell.find("a") if opp_cell else None
        opp_href = opp_link_tag["href"] if opp_link_tag else ""
        opp_name = opp_cell.get_text(strip=True) if opp_cell else ""
        is_unc = "north-carolina" in opp_href or "north carolina" in opp_name.lower()

        if team == "duke":
            if result == "W":
                wins += 1
                if is_away:
                    road_wins += 1
            if pts is not None and pts >= 100:
                games_100 += 1
            if is_unc and pts is not None and opp_pts is not None:
                unc_games.append({
                    "location": "away" if is_away else "home",
                    "duke_pts": pts,
                    "unc_pts": opp_pts,
                    "diff": pts - opp_pts,
                    "result": result,
                })
        else:
            if result == "L":
                total_losses += 1

    if team == "duke":
        agg = sum(g["diff"] for g in unc_games) if unc_games else None
        if agg is None:
            cat = None
        elif agg >= 10:
            cat = "Duke >= 10"
        elif agg > 0:
            cat = "Duke 1-9"
        elif agg == 0:
            cat = "Split"
        elif agg > -10:
            cat = "UNC 1-9"
        else:
            cat = "UNC >= 10"

        return {
            "total_wins": wins,
            "road_wins": road_wins,
            "games_100_plus": games_100,
            "unc_aggregate": agg,
            "unc_aggregate_category": cat,
            "unc_games": unc_games,
        }
    else:
        return {"total_losses": total_losses}


def scrape_gamelog_count(player_link, predicate):
    if not player_link:
        return None
    slug = player_link.rstrip("/").replace(".html", "")
    url = f"{BASE_URL}{slug}/gamelog/2027/"
    try:
        soup = fetch(url)
        table = soup.find("table", id="gamelog")
        if not table:
            print(f"  WARNING: gamelog table not found at {url}")
            return None
        count = 0
        for row in table.find("tbody").find_all("tr"):
            if row.get("class") and "thead" in row.get("class", []):
                continue
            reason_cell = row.find("td", {"data-stat": "reason"})
            if reason_cell and reason_cell.get_text(strip=True):
                continue
            if predicate(row):
                count += 1
        return count
    except Exception as e:
        print(f"  ERROR fetching gamelog {url}: {e}")
        return None


def is_double_double(row):
    def gs(stat):
        cell = row.find("td", {"data-stat": stat})
        return to_int(cell.get_text(strip=True)) if cell else 0

    doubles = sum(1 for s in [gs("pts"), gs("trb"), gs("ast"), gs("blk"), gs("stl")] if (s or 0) >= 10)
    return doubles >= 2


def is_20pt_game(row):
    cell = row.find("td", {"data-stat": "pts"})
    pts = to_int(cell.get_text(strip=True)) if cell else 0
    return (pts or 0) >= 20


def count_players_150min(players):
    return sum(1 for p in players.values() if p.get("total_mp") and p["total_mp"] >= 150)


def get_top_freshman(players):
    best_key = best_combined = None
    for key in FRESHMEN_KEYS:
        p = players.get(key)
        if not p:
            continue
        combined = (p.get("ppg") or 0) + (p.get("rpg") or 0) + (p.get("apg") or 0)
        if best_combined is None or combined > best_combined:
            best_combined = combined
            best_key = key
    display = FRESHMEN_DISPLAY.get(best_key) if best_key else None
    return display, round(best_combined, 1) if best_combined is not None else None


def main():
    data = {
        "last_updated": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
        "team": {},
        "unc": {},
        "players": {},
        "special": {},
    }

    print("Fetching Duke team page...")
    duke_soup = fetch(DUKE_URL)

    print("Parsing player stats...")
    players = scrape_player_stats(duke_soup)

    # Strip internal _link before saving
    data["players"] = {k: {kk: vv for kk, vv in v.items() if kk != "_link"} for k, v in players.items()}

    print("Parsing schedule...")
    sched = scrape_schedule(duke_soup, team="duke")
    data["team"] = {
        "total_wins":           sched.get("total_wins"),
        "road_wins":            sched.get("road_wins"),
        "games_100_plus":       sched.get("games_100_plus"),
        "players_150_min":      count_players_150min(players),
        "unc_aggregate":        sched.get("unc_aggregate"),
        "unc_aggregate_category": sched.get("unc_aggregate_category"),
        "unc_games":            sched.get("unc_games", []),
    }

    print("Fetching UNC team page...")
    unc_soup = fetch(UNC_URL)
    unc_sched = scrape_schedule(unc_soup, team="unc")
    data["unc"] = {"total_losses": unc_sched.get("total_losses")}

    ngongba = players.get("patrick_ngongba", {})
    if ngongba.get("_link"):
        print("Fetching Ngongba game log...")
        dd = scrape_gamelog_count(ngongba["_link"], is_double_double)
        print(f"  Ngongba double-doubles: {dd}")
        data["special"]["ngongba_double_doubles"] = dd
    else:
        data["special"]["ngongba_double_doubles"] = None

    boumtje = players.get("joaquim_boumtje", {})
    if boumtje.get("_link"):
        print("Fetching Boumtje game log...")
        pt20 = scrape_gamelog_count(boumtje["_link"], is_20pt_game)
        print(f"  Boumtje 20pt games: {pt20}")
        data["special"]["boumtje_20pt_games"] = pt20
    else:
        data["special"]["boumtje_20pt_games"] = None

    top_fresh, fresh_combined = get_top_freshman(players)
    data["special"]["top_freshman"] = top_fresh
    data["special"]["top_freshman_combined"] = fresh_combined

    with open("data/season.json", "w") as f:
        json.dump(data, f, indent=2)

    print(f"\nDone. season.json updated at {data['last_updated']}")


if __name__ == "__main__":
    main()
