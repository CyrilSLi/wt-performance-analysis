# Built-in modules
import calendar, csv, json, pickle, re, time
from datetime import datetime, timezone
from glob import glob

# Third-party modules
import brotli
from tqdm import tqdm

from utils import line_count, choice



schedules = sorted(glob(".cache/stop_trips-*.pkl"), reverse=True)
schedule_starts = [int(f.split("-")[-1].split(".")[0]) for f in schedules]
print("Num\tStart Date\n" + "\n".join(f"{i}\t{datetime.fromtimestamp(schedule_start, tz=timezone.utc).strftime("%B %d, %Y")}" for i, schedule_start in enumerate(schedule_starts)))

schedule, schedule_start = choice(list(zip(schedules, schedule_starts)), "Select the schedule to use: ", 1, 1)[0]
directions, stop_trips, dupe_stops, dupe_stops_prefix, schedule_end = pickle.load(open(schedule, "rb"))

csv_files = sorted(glob(".otp-data/Recent_Transit_On-Time_Performance_Data_*.csv"), reverse=True) + sorted(glob(".otp-data/on_time_performance_*.csv"), reverse=True)
print("Num\tFile\n" + "\n".join(f"{i}\t{f.removeprefix('.otp-data/')}" for i, f in enumerate(csv_files)))
csv_files = choice(csv_files, "Select CSV files to process: ", 1)




def print_stats(wrong_service_ids, unknown_trips, min_ts, max_ts):
    print(f"Found and excluded {wrong_service_ids} rows with wrong day of week")
    print(f"Found and excluded {unknown_trips} rows with unknown trips")
    print(f"Date range: {time.strftime('%B %d, %Y', time.gmtime(min_ts))} to {time.strftime('%B %d, %Y', time.gmtime(max_ts))}")


stop_times = {}
try:
    for csv_file in csv_files:
        wrong_service_ids, unknown_trips = 0, 0
        min_ts, max_ts = float("inf"), float("-inf")
        override_dirs = ["1-211 ", "2-211 ", "3-211 "] # Hardcoded case for standby trips
        with open(csv_file) as f:
            for row in tqdm(csv.DictReader(f), desc=f"Processing {csv_file.removeprefix('.otp-data/')}", total=line_count(csv_file), mininterval=0.5):
                scheduled_time = row["Scheduled Time"]
                if (" " in scheduled_time): # Human-readable format
                    time_struct = time.strptime(scheduled_time, "%Y %b %d %I:%M:%S %p")
                else: # ISO8601 format
                    time_struct = datetime.fromisoformat(scheduled_time).timetuple()

                timestamp = int(calendar.timegm(time_struct))
                if timestamp < min_ts:
                    min_ts = timestamp
                if timestamp > max_ts:
                    max_ts = timestamp
                offset_timestamp = timestamp - 10800 # Service day starts at 3am
                if (not (schedule_start <= offset_timestamp < schedule_end)):
                    continue # Skip other schedules' data

                match row["Day Type"]:
                    case "Weekday":
                        service_id = 1
                    case "Saturday":
                        service_id = 2
                    case "Sunday":
                        service_id = 3
                    case _:
                        continue # Skip holidays and other irregular days

                direction_key = f'{service_id}-{row["Route Number"]} {row["Route Destination"]}'
                direction_index = directions.get(direction_key)
                if direction_index is None:
                    direction_index = directions.get(direction_key.replace("via ", "", 1))
                    if direction_index is None:
                        if direction_key not in override_dirs:
                            print(f"WARNING: Unknown direction: {direction_key} (time: {datetime.fromtimestamp(timestamp, tz=timezone.utc)})")
                            if input("Override this direction and continue? ").lower() == "y":
                                override_dirs.append(direction_key)
                            else:
                                raise ValueError("Unknown direction")
                        continue

                trip_key = int(f'{row["Stop Number"]}{time_struct.tm_hour:02d}{time_struct.tm_min:02d}{time_struct.tm_sec:02d}{direction_index}')
                if trip_key not in stop_trips:
                    for level in range(1, dupe_stops.get(row["Stop Number"], 0) + 1): # Test whether this row is a duplicate stop
                        prefix = f"{level}{dupe_stops_prefix}"
                        if int(f"{prefix}{trip_key}") in stop_trips:
                            trip_key = int(f"{prefix}{trip_key}")
                            row["Stop Number"] = f"{prefix}{row['Stop Number']}"
                            break
                    else:
                        # print(f"WARNING: Unknown trip: {trip_key}")
                        unknown_trips += 1
                        continue
                trip_id, stop_sequence = stop_trips[trip_key]

                service_day = offset_timestamp // 86400 - 17167 # Days since 2017-01-01 (first year with data)

                day_of_week = (service_day - 1) % 7 # 0=Monday, 6=Sunday, 2017-01-01 was a Sunday
                if (day_of_week < 5 and service_id != 1) or (day_of_week == 5 and service_id != 2) or (day_of_week == 6 and service_id != 3):
                    # print(f"Skipping trip {trip_id} on service day {service_day} (day of week {day_of_week}) with service_id {service_id}")
                    wrong_service_ids += 1
                    continue # Skip trips that don't match the day of the week

                stop_times.setdefault((trip_id, service_day), []).append((stop_sequence, timestamp - int(row["Deviation"].replace(",", "")), int(row["Stop Number"]), direction_index, time_struct.tm_hour))
        print_stats(wrong_service_ids, unknown_trips, min_ts, max_ts)

except KeyboardInterrupt:
    print_stats(wrong_service_ids, unknown_trips, min_ts, max_ts)
    pass # Allow early exit for debugging



stop_segs = {}
same_stop_segs = set()
trip_info = {}
stats = [{"Segments": set(), "Num Rows": 0, "Max Rows": 0, "SameStop": 0, "Min Time": float("inf"), "Max Time": float("-inf")} for _ in range(24)]

for trip_and_day in tqdm(stop_times, desc="Processing stop segments", total=len(stop_times), mininterval=0.5):
    trip_stop_times = sorted(stop_times[trip_and_day], key=lambda x: x[0])
    for prev, curr in zip(trip_stop_times, trip_stop_times[1:]):

        hour = (curr[4] - 3) % 24
        time_diff = curr[1] - prev[1]
        segment = f"{prev[2]}-{curr[2]}-{curr[3]}"
        hour_stats = stats[hour]

        if prev[2] == curr[2]:
            same_stop_segs.add(segment)
            hour_stats["SameStop"] += 1
            continue # Skip segments that start and end at the same stop

        info, service_day = trip_and_day         # trip_and_day = (trip_info, service_day)
        seg_hour_entry = stop_segs.setdefault(
            segment, {}                          # stop_from-stop_to-direction_index
        ).setdefault(
            service_day, [{} for _ in range(24)] # service_day, list of 24 lists for each hour
        )[hour]                                  # [3am, 4am, ..., 2am]

        if info not in trip_info:
            trip_info[info] = len(trip_info)   # Assign a unique index to each trip_info
        if info in seg_hour_entry:
            raise ValueError(f"Duplicate trip info: {info}")
        seg_hour_entry[info] = time_diff

        hour_stats["Segments"].add(segment)
        hour_stats["Num Rows"] += 1
        # Use if statements instead of max/min for performance
        if len(seg_hour_entry) > hour_stats["Max Rows"]:
            hour_stats["Max Rows"] = len(seg_hour_entry)
        if time_diff < hour_stats["Min Time"]:
            hour_stats["Min Time"] = time_diff
        if time_diff > hour_stats["Max Time"]:
            hour_stats["Max Time"] = time_diff

print(f"Found and excluded {len(same_stop_segs)} same-stop segments")

for seg_key in stop_segs:
    for service_day in stop_segs[seg_key]:
        stop_segs[seg_key][service_day] = "|".join(",".join(f"{v}_{trip_info[k]}" for k, v in sorted(hour.items())) for hour in stop_segs[seg_key][service_day])

with open(f".cache/trip_info-{schedule_start}.txt", "w") as f:
    f.write("\n".join(trip_info))
with open(f".cache/stop_segs-{schedule_start}.json", "w") as f:
    json.dump(stop_segs, f, sort_keys=True, indent=1)

for hour in stats:
    hour["Segments"] = len(hour["Segments"])
print(
    f"Wrote .cache/stop_segs-{schedule_start}.json, Stats:\n\n" +
    f"Totals: {len(stop_segs)} segments, {sum(hour['Segments'] for hour in stats)} hour-segments, {sum(hour['Num Rows'] for hour in stats)} rows\n" +
    f'Hour\t{"\t".join(stats[0].keys()).expandtabs(12)}\n' +
    "\n".join(f"{((i + 3) % 24):02d}\t" + "\t".join(str(v) for v in hour.values()).expandtabs(12) for i, hour in enumerate(stats)) + "\n"
)



schedule_obj = {
    "services": ["Wkd", "Sat", "Sun"],
    "trip_info": list(trip_info)
}

trimmed_stop_segs, stops_used = {}, set()
for seg_key in stop_segs:
    stop_from, stop_to, dir_index = seg_key.split("-")
    stops_used.update((stop_from, stop_to))
    trimmed_stop_segs.setdefault(stop_from, {}).setdefault(stop_to, {})[dir_index] = {day: hours.rstrip("|") for day, hours in stop_segs[seg_key].items()}
schedule_obj["stop_segs"] = trimmed_stop_segs

schedule_obj["directions"] = [i.removeprefix("1-") for i in directions if i.startswith(("1-"))] # Only include one copy of each direction, reconstruct others

orig_stops = json.load(open(f".cache/stops-{schedule_start}.json"))
print(f"{len(stops_used)}/{len(orig_stops)} stops used")
print(f"Unused stops: {sorted(int(x) for x in set(orig_stops) - stops_used)}")
schedule_obj["stops"] = {stop_id: orig_stops[stop_id] for stop_id in stops_used}

dump = json.dumps(schedule_obj, separators=(",", ":"), sort_keys=True)
dump = "window.perfData = " + re.sub(r'"(\w+)":', r"\1:", dump) # Remove quotes from single-word keys (JS object minification)

with open(f".cache/data-{schedule_start}.js", "w") as f:
    f.write(dump)

with open("schedule-info.js", "r+") as f:
    schedule_info_prefix = "window.scheduleInfo = "
    f.seek(len(schedule_info_prefix))
    schedule_info = json.loads(f.read())
    if schedule_start not in schedule_info["schedules"]:
        schedule_info["schedules"].append(schedule_start)
    schedule_info["schedules"].sort(reverse=True)
    f.seek(len(schedule_info_prefix))
    f.write(json.dumps(schedule_info, indent=4, sort_keys=True))
    f.truncate()

if input("Compress data.js with Brotli? (y/n) ").lower() == "y":
    with open(f".cache/data-{schedule_start}.js.br", "wb") as f:
        f.write(brotli.compress(dump.encode("utf-8"), mode=brotli.MODE_TEXT, quality=11, lgwin=24))