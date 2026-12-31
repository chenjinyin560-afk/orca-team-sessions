# Ends the agents on Windows with whatever they have started. Each process that is named here goes into one job of the
# system, and the system ends all that is in it once its last handle is closed: that is when this program is gone, however
# it went. It ends by itself when what it reads from ends, which is when the team server is gone, however that went.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class Job {
  [StructLayout(LayoutKind.Sequential)] struct Basic { public long PerProcess; public long PerJob; public uint Flags; public UIntPtr Least; public UIntPtr Most; public uint Active; public UIntPtr Affinity; public uint Priority; public uint Scheduling; }
  [StructLayout(LayoutKind.Sequential)] struct Counters { public ulong A; public ulong B; public ulong C; public ulong D; public ulong E; public ulong F; }
  [StructLayout(LayoutKind.Sequential)] struct Extended { public Basic Basic; public Counters Counters; public UIntPtr ProcessMemory; public UIntPtr JobMemory; public UIntPtr PeakProcess; public UIntPtr PeakJob; }
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr security, string name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int what, ref Extended about, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  static IntPtr job;
  public static void Make() {
    job = CreateJobObjectW(IntPtr.Zero, null);
    if (job == IntPtr.Zero) throw new Win32Exception();
    Extended about = new Extended();
    about.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if (!SetInformationJobObject(job, 9, ref about, Marshal.SizeOf(typeof(Extended)))) throw new Win32Exception();
  }
  public static void Take(int id) {
    IntPtr process = OpenProcess(0x0101, false, id); // PROCESS_SET_QUOTA | PROCESS_TERMINATE
    if (process == IntPtr.Zero) throw new Win32Exception();
    bool isIn = AssignProcessToJobObject(job, process);
    CloseHandle(process);
    if (!isIn) throw new Win32Exception();
  }
}
'@
[Job]::Make()
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line.StartsWith('-')) { continue } # that one has ended; the system has taken it out of the job
  try { [Job]::Take([int]$line); [Console]::Out.WriteLine("ok $line") } catch { [Console]::Out.WriteLine("no $line") }
}
