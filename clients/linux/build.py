import io
from pathlib import Path
import tarfile
import sys
import gzip

here = Path(__file__).resolve().parent
root = here.parents[1]
output = Path(sys.argv[1])
output.mkdir(parents=True, exist_ok=True)

entries = {
    "bin/personal-workspace": (here / "personal-workspace", 0o755),
    "share/applications/com.personalworkspace.client.desktop": (here / "com.personalworkspace.client.desktop", 0o644),
    "share/icons/hicolor/192x192/apps/com.personalworkspace.client.png": (root / "frontend/public/workspace-192.png", 0o644),
}
control = """Package: personal-workspace-client
Version: 1.1.0
Section: office
Priority: optional
Architecture: all
Depends: python3, python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1
Maintainer: Personal Workspace contributors
Description: Client for a self-hosted Personal Workspace
 Opens a configured workspace in a dedicated application window.
"""


def tar_gz(files):
    target = io.BytesIO()
    with tarfile.open(fileobj=target, mode="w", format=tarfile.USTAR_FORMAT) as archive:
        for name, (data, mode) in sorted(files.items()):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            info.mode = mode
            info.uid = info.gid = 0
            info.uname = info.gname = "root"
            archive.addfile(info, io.BytesIO(data))
    return gzip.compress(target.getvalue(), mtime=0)


def ar_chunk(name, data):
    header = f"{name + '/':16}{0:<12}{0:<6}{0:<6}{0o100644:<8o}{len(data):<10}`\n"
    return header.encode("ascii") + data + (b"\n" if len(data) % 2 else b"")


files = {name: (path.read_bytes(), mode) for name, (path, mode) in entries.items()}
deb = bytearray(b"!<arch>\n")
deb.extend(ar_chunk("debian-binary", b"2.0\n"))
deb.extend(ar_chunk("control.tar.gz", tar_gz({"./control": (control.encode(), 0o644)})))
deb.extend(ar_chunk("data.tar.gz", tar_gz({"./usr/" + name: value for name, value in files.items()})))
deb_path = output / "Personal-Workspace-Linux.deb"
deb_path.write_bytes(deb)
assert deb_path.stat().st_size == len(deb)

portable = {"Personal-Workspace/" + name: value for name, value in files.items()}
portable["Personal-Workspace/START-HERE.txt"] = (b"""Run bin/personal-workspace from the extracted folder.
Your Linux distribution needs Python 3, PyGObject, GTK 3, and WebKitGTK 4.1.
On Debian and Ubuntu, the .deb installs these dependencies and adds the app to your launcher.
Enter the HTTPS address of your workspace server when the app opens.
""", 0o644)
(output / "Personal-Workspace-Linux.tar.gz").write_bytes(tar_gz(portable))
