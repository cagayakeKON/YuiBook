# 另一个程序的窗口：拿到焦点以后不停说现在前台是谁。用来看快捷查询关掉以后焦点回到哪里
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Front {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int process);
  public static uint Now() { uint id; GetWindowThreadProcessId(GetForegroundWindow(), out id); return id; }
}
'@
$form = New-Object Windows.Forms.Form -Property @{ Text = 'YuiBook test'; Width = 320; Height = 160; StartPosition = 'CenterScreen'; TopMost = $false }
$timer = New-Object Windows.Forms.Timer -Property @{ Interval = 100 }
$timer.Add_Tick({
  # 真的快捷键按下时，系统会准许登记它的程序到前面来。测试里没有真的按键，所以由前台的程序准许
  if ([Front]::Now() -eq $PID) { $null = [Front]::AllowSetForegroundWindow(-1) }
  [Console]::Out.WriteLine([Front]::Now()); [Console]::Out.Flush()
})
$form.Add_Shown({ $form.Activate(); $timer.Start() })
[Windows.Forms.Application]::Run($form)
