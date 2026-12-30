export type LogWriteStatus = "written" | "backpressured" | "failed";

export interface LogSink {
  write(line: string): LogWriteStatus;
}

export function createStdoutSink(): LogSink {
  return {
    write(line: string): LogWriteStatus {
      try {
        const result = process.stdout.write(line, "utf8");
        return result === true ? "written" : result === false ? "backpressured" : "failed";
      } catch {
        return "failed";
      }
    }
  };
}
