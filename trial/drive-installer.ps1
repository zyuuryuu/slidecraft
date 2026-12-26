# TRIAL ONLY (#1038): run an NSIS installer the way a person does — press the default button on every page — and print
# what each page or message box said. Stops at a file error (that is what we are looking for) or when it has finished.
param([string]$Exe, [string]$OnError = "stop")
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class W {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr w, P p, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, StringBuilder l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static string Cls(IntPtr h){ var s=new StringBuilder(64); GetClassName(h,s,64); return s.ToString(); }
  public static string Txt(IntPtr h){ var s=new StringBuilder(2000); IntPtr r; SendMessageTimeout(h,13,(IntPtr)2000,s,2,1000,out r); return s.ToString(); }
  public static List<IntPtr> Tops(){ var o=new List<IntPtr>(); EnumWindows((h,l)=>{ if(IsWindowVisible(h)&&Cls(h)=="#32770") o.Add(h); return true; }, IntPtr.Zero); return o; }
  public static List<IntPtr> Kids(IntPtr w){ var o=new List<IntPtr>(); EnumChildWindows(w,(h,l)=>{ if(IsWindowVisible(h)) o.Add(h); return true; }, IntPtr.Zero); return o; }
}
"@
$p = Start-Process $Exe -PassThru; $seen = @{}; $end = (Get-Date).AddSeconds(100)
while ((Get-Date) -lt $end) {
  Start-Sleep -Milliseconds 700
  $tops = [W]::Tops()
  if ($p.HasExited -and $tops.Count -eq 0) { "INSTALLER EXITED code $($p.ExitCode)"; exit 0 }
  # Message boxes come last in ownership, first in z-order.
  foreach ($w in $tops) {
    $kids = [W]::Kids($w); $t = ($kids | ForEach-Object { [W]::Txt($_) } | Where-Object { $_ }) -join " | "
    $key = "$([W]::Txt($w)) :: $t"; if (-not $seen[$key]) { $seen[$key] = 1; "PAGE $($key -replace '\s+',' ')" }
    if ($t -match "Error opening file") { if ($OnError -eq "stop") { "STOPPED AT FILE ERROR"; exit 0 } }
    $b = $kids | Where-Object { [W]::Cls($_) -eq "Button" -and [W]::IsWindowEnabled($_) }
    $hit = $false
    foreach ($name in "I &Agree","I Agree","&Install","&Next >","&Uninstall","&Close","&Finish","OK","&Yes") {
      $x = $b | Where-Object { [W]::Txt($_) -eq $name } | Select-Object -First 1
      if ($x) { "  press $name"; [void][W]::PostMessage($x, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero); $hit = $true; break }
    }
    if ($hit) { break }
  }
}
"TIMEOUT"
