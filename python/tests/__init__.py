"""The package's tests.

The lists every implementation is held to are at the top of the
repository, beside the packages. A source archive of this package
carries them beside the tests.
"""

import pathlib

_HERE = pathlib.Path(__file__).parent
VECTORS = next(place for place in (_HERE.parents[1] / "vectors", _HERE.parent / "vectors") if place.is_dir())
