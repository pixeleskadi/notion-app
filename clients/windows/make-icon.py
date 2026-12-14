from pathlib import Path
import struct

here = Path(__file__).parent
png = (here.parents[1] / "frontend/public/workspace-192.png").read_bytes()
header = struct.pack("<HHH", 0, 1, 1)
image = struct.pack("<BBBBHHII", 192, 192, 0, 0, 1, 32, len(png), 22)
(here / "workspace.ico").write_bytes(header + image + png)
