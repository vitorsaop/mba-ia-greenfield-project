import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ProcessFailedError,
  ProcessTimeoutError,
  runProcess,
} from './run-process.util';

const TIMEOUT_MS = 5_000;

describe('runProcess', () => {
  it('should return what the process wrote to both outputs', async () => {
    const output = await runProcess(
      'sh',
      ['-c', 'printf result; printf warning >&2'],
      TIMEOUT_MS,
    );

    expect(output.stdout.toString()).toBe('result');
    expect(output.stderr).toBe('warning');
  });

  it('should reject with the error output when the process fails', async () => {
    const failure = runProcess(
      'sh',
      ['-c', 'printf broken >&2; exit 3'],
      TIMEOUT_MS,
    );

    await expect(failure).rejects.toThrow(ProcessFailedError);
    await expect(failure).rejects.toMatchObject({ output: 'broken' });
  });

  it('should keep the signature of a URL out of the error', async () => {
    const signedUrl = 'http://storage/video?X-Amz-Signature=secret:';

    await expect(
      runProcess(
        'sh',
        ['-c', `echo '${signedUrl} not found' >&2; exit 1`],
        TIMEOUT_MS,
      ),
    ).rejects.toThrow('sh failed: http://storage/video not found');
  });

  it('should reject when the command does not exist', async () => {
    await expect(runProcess('no-such-tool', [], TIMEOUT_MS)).rejects.toThrow(
      ProcessFailedError,
    );
  });

  it('should end a process that exceeds the time limit', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'run-process-'));
    const pidFile = join(directory, 'pid');

    await expect(
      runProcess('sh', ['-c', `echo $$ > ${pidFile}; exec sleep 30`], 300),
    ).rejects.toThrow(ProcessTimeoutError);

    const pid = Number(await readFile(pidFile, 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
    await rm(directory, { recursive: true });
  });
});
