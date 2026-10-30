"""One cooperating kit command per archive; OS releases locks after a crash."""
import os
from contextlib import contextmanager
from pathlib import Path

@contextmanager
def archive_lock(root):
    path=Path(root)/'.turathkit.lock'
    path.parent.mkdir(parents=True,exist_ok=True)
    f=path.open('a+b')
    try:
        if f.seek(0,2)==0:f.write(b'0');f.flush()
        f.seek(0)
        try:
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError as e:
            raise RuntimeError('Another TurathKit command is using this archive. Let it finish or stop it in its own window; then retry. Do not delete database files.') from e
        try:yield
        finally:
            f.seek(0)
            if os.name=='nt':msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)
            else:fcntl.flock(f.fileno(),fcntl.LOCK_UN)
    finally:f.close()
