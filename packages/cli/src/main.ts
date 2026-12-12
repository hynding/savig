/** `savig` command line (roadmap 15 slice 5). See ./cli.ts. */
import { runCli } from './cli';

process.exitCode = runCli(process.argv.slice(2), {
  out: (s) => process.stdout.write(s),
  err: (s) => process.stderr.write(s),
});
