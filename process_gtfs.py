# Built-in modules
import calendar, csv, json, os, pickle, time
from base64 import b64encode
from glob import glob
from zipfile import ZipFile

# Third-party modules
from tqdm import tqdm

from utils import choice, line_count



feeds = sorted(glob(".gtfs-feeds/mdb-717-*.zip"), reverse=True)
print("Num\tFile\n" + "\n".join(f"{i}\t{f.removeprefix('.gtfs-feeds/')}" for i, f in enumerate(feeds)))

for gtfs_zip in choice(feeds, "Select feeds to process: ", 1):
    print(f"Processing {gtfs_zip.removeprefix('.gtfs-feeds/')}")
    for i in glob(".gtfs/*"):
        if i != ".gtfs/.gitkeep":
            os.remove(i)
    with ZipFile(gtfs_zip) as zf:
        zf.extractall(".gtfs")

    with open(".gtfs/calendar.txt") as f_calendar:
        cal = list(csv.DictReader(f_calendar))
        start_date, end_date = cal[0]["start_date"], cal[0]["end_date"]
        if not all(row["start_date"] == start_date and row["end_date"] == end_date for row in cal[1:]):
            raise ValueError("Inconsistent calendar dates")
        start_ts = int(calendar.timegm(time.strptime(start_date, "%Y%m%d")))
        print(f"Schedule: {start_ts}")
        end_ts = int(calendar.timegm(time.strptime(end_date, "%Y%m%d"))) + 86400

        services = {}
        for row in cal:
            service_id = row["service_id"]
            if len(service_id) != 1:
                continue # Skip special services
            if all(row[day] == "1" for day in ["monday", "tuesday", "wednesday", "thursday", "friday"]):
                services[service_id] = 1
            elif row["saturday"] == "1":
                services[service_id] = 2
            elif row["sunday"] == "1":
                services[service_id] = 3
        if len(services) != 3:
            raise ValueError("Missing service IDs")

    directions = set()
    with open(".gtfs/trips.txt") as f_trips:
        for row in tqdm(csv.DictReader(f_trips), total=line_count(".gtfs/trips.txt")):
            for i in range(1, 4):
                directions.add(f'{i}-{row["route_id"]} {row["trip_headsign"]}')
    directions = {direction: i for i, direction in enumerate(sorted(directions))}
    directions_reverse = {i: direction for direction, i in directions.items()}

    with open(f".cache/directions-{start_ts}.txt", "w") as f:
        f.write("\n".join(directions))

    trips, trip_runs = {}, {}
    with open(".gtfs/trips.txt") as f_trips:
        for row in tqdm(csv.DictReader(f_trips), total=line_count(".gtfs/trips.txt")):
            service_id = services.get(row["service_id"], 4)
            if service_id > 3:
                continue # Skip trips that don't run on regular days
            trips[row["trip_id"]] = directions[f'{service_id}-{row["route_id"]} {row["trip_headsign"]}']
            trip_runs[row["trip_id"]] = row["block_id"]

    # Ensure that trip_keys are unique for duplicate stops by being longer than all non-duplicate trip IDs.
    trip_id_len_variation = max(len(str(trip_id)) for trip_id in trips.keys()) - min(len(str(trip_id)) for trip_id in trips.keys())
    dupe_stops_prefix = "0" * trip_id_len_variation

    stop_trips, stops_per_trip, dupe_stops, spirit_dirs = {}, {}, {}, set()
    with open(".gtfs/stop_times.txt") as f_stop_times:
        for row in tqdm(csv.DictReader(f_stop_times), total=line_count(".gtfs/stop_times.txt")):
            trip_id = row["trip_id"]
            if trip_id not in trips:
                continue # Skip trips that don't run on regular days
            arrival_time = f'{(int(row["arrival_time"][:2]) % 24):02d}{row["arrival_time"][2:].replace(":", "")}'
            stop_id = row["stop_id"]
            dir_index = trips[trip_id]

            if (directions_reverse[dir_index].split()[0].lstrip("123") in ("-1", "-2", "-3")):
                if (dir_index not in spirit_dirs):
                    print(f"Skipping Downtown Spirit direction: {directions_reverse[dir_index]}")
                    spirit_dirs.add(dir_index)
                continue

            stops_in_trip = stops_per_trip.setdefault(trip_id, [])
            if stop_id in stops_in_trip:
                if f"{stop_id}{arrival_time}{dir_index}" in stop_trips:
                    raise NotImplementedError(f"{directions_reverse[dir_index]} has undistinguishable duplicate stops times at {stop_id}")
                dupe_level = stops_in_trip.count(stop_id)
                if dupe_level > 9:
                    raise NotImplementedError(f"Stop {stop_id} in trip {trip_id} has more than 9 duplicates")

                dupe_stops[stop_id] = max(dupe_stops.get(stop_id, 0), dupe_level)
                stop_id = int(f"{dupe_level}{dupe_stops_prefix}{stop_id}")

            stops_in_trip.append(row["stop_id"]) # Use original stop_id to track duplicates

            trip_key = int(f"{stop_id}{arrival_time}{dir_index}")
            if trip_key in stop_trips:
                del stop_trips[trip_key]
                print(f"WARNING: Removing two {directions_reverse[dir_index]} trips at {stop_id} with the same time of {row['arrival_time']}")
                continue
            stop_trips[trip_key] = (f"{trip_id}_{trip_runs[trip_id]}", int(row["stop_sequence"]))
    
    with open(f".cache/stop_trips-{start_ts}.pkl", "wb") as f:
        pickle.dump((directions, stop_trips, dupe_stops, dupe_stops_prefix, end_ts), f)

    with open(".gtfs/stops.txt") as f_stops, open(f".cache/stops-{start_ts}.json", "w") as f:
        stops = {}
        for row in csv.DictReader(f_stops):
            stop_id = row["stop_id"]
            stops[stop_id] = [row["stop_name"], float(row["stop_lat"]), float(row["stop_lon"])]
            if stop_id in dupe_stops:
                for level in range(1, dupe_stops[stop_id] + 1):
                    dupe_stop_id = f"{level}{dupe_stops_prefix}{stop_id}"
                    stops[dupe_stop_id] = [
                        f"{row['stop_name']} (copy {level})",
                        float(row["stop_lat"]),
                        float(row["stop_lon"])
                    ]
                    print(f"Added duplicate stop {dupe_stop_id} for {stop_id} (copy {level})")
        json.dump(stops, f, indent=1, sort_keys=True)