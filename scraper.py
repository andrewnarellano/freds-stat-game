#!/usr/bin/env python3
import requests
from bs4 import BeautifulSoup
import json
import time
import re
from datetime import datetime

BASE_URL = "https://www.sports-reference.com"
DUKE_STATS_URL    = f"{BASE_URL}/cbb/schools/duke/men/2027.html"
DUKE_SCHEDULE_URL = f"{BASE_URL}/cbb/schools/duke/men/2027-schedule.html"
UNC_SCHEDULE_URL  = f"{BASE_URL}/cbb/schools/north-carolina/men/2027-schedule.html"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}

# Actual names as they appear on sports-reference → data key
TRACKED_PLAYERS = {
    "John Blackwell":          "john_blackwell",
    "Dame Sarr":               "dame_sarr",
    "Deron Rippey Jr.":        "deron_rippey",
    "Joaquim Boumtje Boumtje": "joaquim_boumtje",
    "Patrick Ngongba II":      "patrick_ngongba",
    "Caleb Foster":            "caleb_foster",
    "Cayden Boozer":           "cayden_boozer",
    "Cameron Williams":        "cameron_williams",
    "Drew Scharnowski":        "drew_scharnowski",
    "Jacob Theodosiou":        "jacob_theodosiou",
    "Sebastian Wilkins":       "sebastian_wilkins",
    "Maxime Meyer":            "maxime_meyer",
    "Bryson Howard":           "bryson_howard",
}

FRESHMEN_KEYS = ["deron_rippey", "maxime_meyer", "bryson_howard", "cameron_williams"]
FRESHMEN_DISPLAY = {
    "deron_rippey":     "Deron Rippey",
    "maxime_meyer":     "Maxime Meyer",
    "bryson_howard":    "Bryson Howard",
    "cameron_williams": "Cameron Williams",
}


def fetch(url, delay=3):
    time.sleep(delay)
    resp = requests.get(url, headers=HEADERS, timeout=30)
    resp.raise_for_status()
    # Uncomment HTML comments that wrap deferred tables
    html = re.sub(r'<!--\s*(.*?)\s*-->', r'\1', resp.text, flags=re.DOTALL)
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


def scrape_player_stats(soup):
    """Parse players_per_game table from team stats page."""
    players = {}
    table = soup.find("table", id="players_per_game")
    if not table:
        print("  WARNING: players_per_game table not found")
        return players

    for row in table.find("tbody").find_all("tr"):
        if row.get("class") and "thead" in row.get("class", []):
            continue

        name_cell = row.find("td", {"data-stat": "name_display"})
        if not name_cell:
            continue

        raw_name = name_cell.get_text(strip=True)
        player_key = TRACKED_PLAYERS.get(raw_name)
        if not player_key:
            continue

        def gs(stat):
            cell = row.find("td", {"data-stat": stat})
            return cell.get_text(strip=True) if cell else None

        g = to_int(gs("games")) or 0
        mp_pg = to_float(gs("mp_per_g"))
        total_mp = round(mp_pg * g) if mp_pg and g else None
        fga_pg = to_float(gs("fga_per_g"))

        link_tag = name_cell.find("a")
        player_link = link_tag["href"] if link_tag else None

        players[player_key] = {
            "name":     raw_name,
            "g":        g,
            "total_mp": total_mp,
            "ppg":      to_float(gs("pts_per_g")),
            "rpg":      to_float(gs("trb_per_g")),
            "apg":      to_float(gs("ast_per_g")),
            "bpg":      to_float(gs("blk_per_g")),
            "spg":      to_float(gs("stl_per_g")),
            "fg_pct":   to_float(gs("fg_pct")),
            "fg3_pct":  to_float(gs("fg3_pct")),
            "fga_pg":   fga_pg,
            "_link":    player_link,
        }
        print(f"  {raw_name}: {g}g, {gs('pts_per_g')} ppg, {gs('trb_per_g')} rpg")

    return players


def scrape_schedule(soup, team="duke"):
    """Parse schedule table. Returns team stats dict."""
    table = soup.find("table", id="schedule")
    if not table:
        print("  WARNING: schedule table not found")
        return {}

    wins = road_wins = games_100 = total_losses = 0
    unc_games = []

    for row in table.find("tbody").find_all("tr"):
        if row.get("class") and "thead" in row.get("class", []):
            continue

        def gs(stat):
            cell = row.find("td", {"data-stat": stat})
            return cell.get_text(strip=True) if cell else None

        result = gs("game_result")
        if not result or result not in ("W", "L"):
            continue

        pts     = to_int(gs("pts"))
        opp_pts = to_int(gs("opp_pts"))
        loc     = gs("game_location") or ""   # '' = home, '@' = away, 'N' = neutral
        opp     = gs("opp_name") or ""
        is_away = loc == "@"
        is_unc  = "north carolina" in opp.lower()

        if team == "duke":
            if result == "W":
                wins += 1
                if is_away:
                    road_wins += 1
            if pts is not None and pts >= 100:
                games_100 += 1
            if is_unc and pts is not None and opp_pts is not None:
                unc_games.append({
                    "location": "away" if is_away else ("neutral" if loc == "N" else "home"),
                    "duke_pts": pts,
                    "unc_pts":  opp_pts,
                    "diff":     pts - opp_pts,
                    "result":   result,
                })
        else:  # unc losses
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
            "total_wins":             wins,
            "road_wins":              road_wins,
            "games_100_plus":         games_100,
            "unc_aggregate":          agg,
            "unc_aggregate_category": cat,
            "unc_games":              unc_games,
        }
    else:
        return {"total_losses": total_losses}


def scrape_gamelog_count(player_href, predicate):
    """Count games matching predicate from player_game_log table."""
    if not player_href:
        return None
    slug = player_href.rstrip("/").replace(".html", "")
    url = f"{BASE_URL}{slug}/gamelog/2027/"
    try:
        soup = fetch(url)
        table = soup.find("table", id="player_game_log")
        if not table:
            print(f"  WARNING: player_game_log not found at {url}")
            return None

        count = 0
        for row in table.find("tbody").find_all("tr"):
            if row.get("class") and "thead" in row.get("class", []):
                continue
            # Skip DNP rows — mp will be empty
            mp_cell = row.find("td", {"data-stat": "mp"})
            if not mp_cell or not mp_cell.get_text(strip=True):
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
    return (to_int(cell.get_text(strip=True)) if cell else 0) >= 20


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
    return display, (round(best_combined, 1) if best_combined is not None else None)


def main():
    data = {
        "last_updated": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
        "team": {},
        "unc": {},
        "players": {},
        "special": {},
    }

    print("Fetching Duke player stats page...")
    stats_soup = fetch(DUKE_STATS_URL)
    players = scrape_player_stats(stats_soup)
    data["players"] = {k: {kk: vv for kk, vv in v.items() if kk != "_link"} for k, v in players.items()}

    print("\nFetching Duke schedule page...")
    sched_soup = fetch(DUKE_SCHEDULE_URL)
    sched = scrape_schedule(sched_soup, team="duke")
    data["team"] = {
        "total_wins":             sched.get("total_wins"),
        "road_wins":              sched.get("road_wins"),
        "games_100_plus":         sched.get("games_100_plus"),
        "players_150_min":        count_players_150min(players),
        "unc_aggregate":          sched.get("unc_aggregate"),
        "unc_aggregate_category": sched.get("unc_aggregate_category"),
        "unc_games":              sched.get("unc_games", []),
    }
    print(f"  Wins: {sched.get('total_wins')}, Road: {sched.get('road_wins')}, 100pt: {sched.get('games_100_plus')}")

    print("\nFetching UNC schedule page...")
    unc_soup = fetch(UNC_SCHEDULE_URL)
    unc = scrape_schedule(unc_soup, team="unc")
    data["unc"] = {"total_losses": unc.get("total_losses")}
    print(f"  UNC losses: {unc.get('total_losses')}")

    ngongba = players.get("patrick_ngongba", {})
    if ngongba.get("_link"):
        print(f"\nFetching Ngongba game log ({ngongba['_link']})...")
        dd = scrape_gamelog_count(ngongba["_link"], is_double_double)
        print(f"  Double-doubles: {dd}")
        data["special"]["ngongba_double_doubles"] = dd
    else:
        print("\nNgongba not found in roster")
        data["special"]["ngongba_double_doubles"] = None

    boumtje = players.get("joaquim_boumtje", {})
    if boumtje.get("_link"):
        print(f"\nFetching Boumtje game log ({boumtje['_link']})...")
        pt20 = scrape_gamelog_count(boumtje["_link"], is_20pt_game)
        print(f"  20pt games: {pt20}")
        data["special"]["boumtje_20pt_games"] = pt20
    else:
        print("\nBoumtje not found in roster")
        data["special"]["boumtje_20pt_games"] = None

    top_fresh, fresh_combined = get_top_freshman(players)
    data["special"]["top_freshman"] = top_fresh
    data["special"]["top_freshman_combined"] = fresh_combined
    print(f"\nTop freshman: {top_fresh} ({fresh_combined} combined)")

    with open("data/season.json", "w") as f:
        json.dump(data, f, indent=2)

    print(f"\nDone. season.json updated at {data['last_updated']}")


if __name__ == "__main__":
    main()
