import { execFile, type ExecFileException } from 'node:child_process';
import { promisify } from 'node:util';

const MAX_OUTPUT_BYTES = 16 * 1024 ** 2;
const URL_WITH_QUERY = /(https?:\/\/[^\s?]+)\?\S*/g;

const execFileAsync = promisify(execFile);

export interface ProcessOutput {
  stdout: Buffer;
  stderr: string;
}

export class ProcessFailedError extends Error {
  readonly output: string;

  constructor(command: string, output: string) {
    // As URLs vêm assinadas, e a assinatura não pode parar nos logs.
    const safeOutput = output.replace(URL_WITH_QUERY, '$1').trim();
    super(`${command} failed: ${safeOutput}`);
    this.name = 'ProcessFailedError';
    this.output = safeOutput;
  }
}

export class ProcessTimeoutError extends Error {
  constructor(command: string, timeoutMs: number) {
    super(`${command} did not finish in ${timeoutMs} ms`);
    this.name = 'ProcessTimeoutError';
  }
}

/** Executa sem shell e encerra o processo quando ele passa de `timeoutMs`. */
export async function runProcess(
  command: string,
  args: string[],
  timeoutMs: number,
): Promise<ProcessOutput> {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      encoding: 'buffer',
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    return { stdout, stderr: stderr.toString() };
  } catch (error) {
    const { killed, code, stderr } = error as ExecFileException & {
      stderr?: Buffer;
    };
    if (killed) {
      throw new ProcessTimeoutError(command, timeoutMs);
    }
    throw new ProcessFailedError(
      command,
      stderr?.toString() || `exit code ${code}`,
    );
  }
}
