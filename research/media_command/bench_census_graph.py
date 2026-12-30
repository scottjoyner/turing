"""Local fixture costs only: projection and comparison are not equivalent checks."""
import json
import statistics
import time

from census_graph import project_graph, compare_graphs
from census_observation import digest
from test_census_graph import fixture


def measure(fn):
    for _ in range(3):
        fn()
    values = []
    for _ in range(21):
        start = time.perf_counter_ns()
        fn()
        values.append(time.perf_counter_ns()-start)
    return round(statistics.median(values)/1e6,6)


if __name__ == '__main__':
    for size in (1024, 1048576, 16777216):
        a,r,o,s = fixture(n=30, artifact=b'X'*size)
        g = project_graph(a,r,o,**s); p = digest(g)
        print(json.dumps(dict(artifact_bytes=size, frames=30, samples=21,
            graph_bytes=len(g), projection_median_ms=measure(lambda:project_graph(a,r,o,**s)),
            comparison_median_ms=measure(lambda:compare_graphs(g,g,before_pin=p,after_pin=p))),sort_keys=True))
