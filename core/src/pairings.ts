type Fitting<Job, Result> = (job: Job) => Result[];

function mostPairs<Job, Result>(jobs: Job[], fitting: Fitting<Job, Result>): Map<Job, Result> {
  const jobOf = new Map<Result, Job>();
  const serve = (job: Job, tried: Set<Result>): boolean =>
    fitting(job).some((result) => {
      if (tried.has(result)) return false;
      tried.add(result);
      const holder = jobOf.get(result);
      if (holder !== undefined && !serve(holder, tried)) return false;
      jobOf.set(result, job);
      return true;
    });
  for (const job of jobs) serve(job, new Set());
  return new Map([...jobOf].map(([result, job]) => [job, result]));
}

export function waysToPair<Job, Result>(jobs: Job[], fitting: Fitting<Job, Result>) {
  const pairs = mostPairs(jobs, fitting);
  const taken = new Set(pairs.values());
  const others = (job: Job) => jobs.filter((each) => each !== job);
  const without =
    (result: Result): Fitting<Job, Result> =>
    (job) =>
      fitting(job).filter((each) => each !== result);
  return {
    pairs,
    isServedInEveryWay: (job: Job) => pairs.has(job) && mostPairs(others(job), fitting).size < pairs.size,
    isLeftOverInSomeWay: (result: Result) => !taken.has(result) || mostPairs(jobs, without(result)).size === pairs.size,
  };
}
