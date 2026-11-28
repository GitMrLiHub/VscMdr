[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$vscIconDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\launcher\assets'))
New-Item -ItemType Directory -Force -Path $vscIconDirectory | Out-Null
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
public static class VscMdrIconWriter {
  static PointF[] Points(params float[] p) {
    var result = new PointF[p.Length / 2];
    for (int i = 0; i < result.Length; i++) result[i] = new PointF(p[i * 2], p[i * 2 + 1]);
    return result;
  }
  public static void Write(string file, bool app) {
    int[] sizes = {16, 24, 32, 48, 64, 128, 256};
    var frames = new byte[sizes.Length][];
    for (int i = 0; i < sizes.Length; i++) {
      using (var bitmap = new Bitmap(sizes[i], sizes[i], PixelFormat.Format32bppArgb))
      using (var g = Graphics.FromImage(bitmap))
      using (var blue = new Pen(Color.FromArgb(36,104,166),3))
      using (var edge = new Pen(Color.FromArgb(36,104,166),3))
      using (var paper = new SolidBrush(Color.FromArgb(248,251,255)))
      using (var fold = new SolidBrush(Color.FromArgb(198,224,246))) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.ScaleTransform(sizes[i] / 64f, sizes[i] / 64f);
        blue.StartCap = blue.EndCap = LineCap.Round; blue.LineJoin = edge.LineJoin = LineJoin.Round;
        if (app) {
          using (var navy = new SolidBrush(Color.FromArgb(23,72,124)))
          using (var rounded = new GraphicsPath()) {
            rounded.AddArc(3,3,24,24,180,90); rounded.AddArc(37,3,24,24,270,90);
            rounded.AddArc(37,37,24,24,0,90); rounded.AddArc(3,37,24,24,90,90); rounded.CloseFigure();
            g.FillPath(navy, rounded);
          }
          g.FillPolygon(paper, Points(16,10,39,10,51,22,51,55,16,55));
          g.FillPolygon(fold, Points(39,10,39,22,51,22));
          g.DrawLines(blue,Points(23,43,23,29,29,36,35,29,35,43));
          g.DrawLine(blue,44,30,44,43); g.DrawLines(blue,Points(40,38,44,43,48,38));
        } else {
          var outline = Points(13,5,38,5,53,20,53,59,13,59);
          g.FillPolygon(paper,outline); g.DrawPolygon(edge,outline);
          g.FillPolygon(fold,Points(38,5,38,20,53,20)); g.DrawLines(edge,Points(38,5,38,20,53,20));
          g.DrawLines(blue,Points(21,43,21,29,28,37,35,29,35,43));
          g.DrawLine(blue,45,30,45,43); g.DrawLines(blue,Points(40,38,45,43,50,38));
        }
        using (var data = new MemoryStream()) { bitmap.Save(data,ImageFormat.Png); frames[i] = data.ToArray(); }
      }
    }
    using (var output = new BinaryWriter(File.Create(file))) {
      output.Write((ushort)0); output.Write((ushort)1); output.Write((ushort)sizes.Length);
      uint offset = (uint)(6 + 16 * sizes.Length);
      for (int i = 0; i < sizes.Length; i++) {
        output.Write((byte)(sizes[i] == 256 ? 0 : sizes[i])); output.Write((byte)(sizes[i] == 256 ? 0 : sizes[i]));
        output.Write((byte)0); output.Write((byte)0); output.Write((ushort)1); output.Write((ushort)32);
        output.Write((uint)frames[i].Length); output.Write(offset); offset += (uint)frames[i].Length;
      }
      foreach (var frame in frames) output.Write(frame);
    }
  }
}
'@
[VscMdrIconWriter]::Write((Join-Path $vscIconDirectory 'vscmdr.ico'), $true)
[VscMdrIconWriter]::Write((Join-Path $vscIconDirectory 'markdown.ico'), $false)
Write-Output 'Generated application and Markdown icons (16-256 px).'
