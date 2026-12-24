# Built-in modules
from glob import glob
from pathlib import Path

from utils import choice, file_schedule, repr_schedule_start

cache_files = [
    ".cache/data-*.js",
    ".cache/directions-*.txt",
    ".cache/stops-*.json",
    ".cache/stop_segs-*.json",
    ".cache/stop_trips-*.pkl",
    ".cache/trip_info-*.txt"
]
print("Num\tFile\n" + "\n".join(f"{i}\t{f}" for i, f in enumerate(cache_files)))
keep_files = choice(cache_files, "Select files to keep (default: directions-*.txt, stop_segs-*.json; data-*.js.br is always kept): ")
if len(keep_files) == 0:
    keep_files = [".cache/data-*.js.br", ".cache/directions-*.txt", ".cache/stop_segs-*.json"]

schedule_starts = [file_schedule(f) for f in sorted(glob(".cache/data-*.js.br"), reverse=True)]
print("Num\tStart Date\n" + "\n".join(f"{i}\t{repr_schedule_start(schedule_start)}" for i, schedule_start in enumerate(schedule_starts)))
clear_schedules = choice(schedule_starts, "Select schedules to clear: ", 1)

count = 0
for file_type in cache_files:
    for file_path in glob(file_type):
        schedule = file_schedule(file_path)
        if schedule not in schedule_starts:
            print(f"Removing orphaned file: {file_path}")
            Path(file_path).unlink(missing_ok=True)
            count += 1
        if file_type in keep_files or schedule not in clear_schedules:
            continue
        print(f"Removing file: {file_path}")
        Path(file_path).unlink(missing_ok=True)
        count += 1
print(f"{count} file(s) removed.")