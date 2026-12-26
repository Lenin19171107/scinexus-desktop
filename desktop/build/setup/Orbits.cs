using System;
using System.Windows;
using System.Windows.Media;

namespace OpenScienceSetup
{
    // Three metal orbits around the app tile. The lit share of every orbit is the
    // installed share, and the electron marks the current position.
    internal sealed class Orbits : FrameworkElement
    {
        public static readonly DependencyProperty ProgressProperty = DependencyProperty.Register(
            "Progress", typeof(double), typeof(Orbits),
            new FrameworkPropertyMetadata(0.0, FrameworkPropertyMetadataOptions.AffectsRender));

        public static readonly DependencyProperty HaltedProperty = DependencyProperty.Register(
            "Halted", typeof(bool), typeof(Orbits),
            new FrameworkPropertyMetadata(false, FrameworkPropertyMetadataOptions.AffectsRender));

        private const double Major = 186;
        private const double Minor = 86;
        private const double Weight = 1.4;
        private const double Lean = 0.78;

        private static readonly double[] Tilts = { -31, 29, 89 };
        private static readonly double[] Starts = { 206, 334, 158 };

        private static readonly Geometry Ring = BuildRing();
        private static readonly Brush Rest = BuildMetal(0x66, 0x1A, 0x40);
        private static readonly Brush Lit = BuildMetal(0xFF, 0xC2, 0xFF);
        private static readonly Brush Electron = Solid(0x3B, 0x82, 0xF6);
        private static readonly Brush ElectronHalted = Solid(0x8D, 0x93, 0x9C);
        private static readonly Pen ElectronEdge = Frozen(new Pen(Solid(0xDB, 0xEA, 0xFE), 1.5));
        private static readonly Pen ElectronGap = Frozen(new Pen(Solid(0x13, 0x14, 0x17), 5));

        public double Progress
        {
            get { return (double)GetValue(ProgressProperty); }
            set { SetValue(ProgressProperty, value); }
        }

        public bool Halted
        {
            get { return (bool)GetValue(HaltedProperty); }
            set { SetValue(HaltedProperty, value); }
        }

        protected override void OnRender(DrawingContext context)
        {
            double share = Math.Max(0, Math.Min(1, Progress));
            context.PushTransform(new TranslateTransform(ActualWidth / 2, ActualHeight / 2));
            for (int index = 0; index < Tilts.Length; index++)
            {
                context.PushTransform(new RotateTransform(Tilts[index]));
                context.DrawGeometry(Rest, null, Ring);
                if (share >= 1)
                {
                    context.DrawGeometry(Lit, null, Ring);
                }
                else if (share > 0)
                {
                    context.PushClip(BuildWedge(Starts[index], share * 360));
                    context.DrawGeometry(Lit, null, Ring);
                    context.Pop();
                }
                context.Pop();
            }
            for (int index = 0; index < Tilts.Length; index++)
            {
                context.PushTransform(new RotateTransform(Tilts[index]));
                Point position = OnOrbit(Starts[index] + share * 360, 1);
                context.DrawEllipse(null, ElectronGap, position, 6, 6);
                context.DrawEllipse(Halted ? ElectronHalted : Electron, ElectronEdge, position, 5, 5);
                context.Pop();
            }
            context.Pop();
        }

        private static Point OnOrbit(double degrees, double scale)
        {
            double angle = degrees * Math.PI / 180;
            return new Point(Math.Cos(angle) * Major * scale, Math.Sin(angle) * Minor * scale);
        }

        // Two offset ellipses leave a band that is thick on the near side and thin on the far side.
        private static Geometry BuildRing()
        {
            var outer = new EllipseGeometry(new Point(0, 0), Major + Weight / 2, Minor + Weight / 2);
            var inner = new EllipseGeometry(new Point(0, -Lean), Major - Weight / 2, Minor - Weight / 2);
            var ring = new CombinedGeometry(GeometryCombineMode.Exclude, outer, inner);
            Geometry flat = ring.GetFlattenedPathGeometry(0.02, ToleranceType.Absolute);
            flat.Freeze();
            return flat;
        }

        private static Geometry BuildWedge(double start, double sweep)
        {
            var geometry = new StreamGeometry();
            using (StreamGeometryContext path = geometry.Open())
            {
                path.BeginFigure(new Point(0, 0), true, true);
                int steps = Math.Max(1, (int)Math.Ceiling(sweep / 4));
                for (int step = 0; step <= steps; step++)
                {
                    path.LineTo(OnOrbit(start + sweep * step / steps, 1.2), false, false);
                }
            }
            geometry.Freeze();
            return geometry;
        }

        private static Brush BuildMetal(byte near, byte middle, byte far)
        {
            var brush = new LinearGradientBrush();
            brush.StartPoint = new Point(0.08, 1);
            brush.EndPoint = new Point(0.92, 0);
            brush.GradientStops.Add(new GradientStop(Color.FromArgb(near, 0xF3, 0xF5, 0xF7), 0));
            brush.GradientStops.Add(new GradientStop(Color.FromArgb(middle, 0xC9, 0xCE, 0xD4), 0.52));
            brush.GradientStops.Add(new GradientStop(Color.FromArgb(far, 0xF3, 0xF5, 0xF7), 1));
            brush.Freeze();
            return brush;
        }

        private static Brush Solid(byte red, byte green, byte blue)
        {
            var brush = new SolidColorBrush(Color.FromRgb(red, green, blue));
            brush.Freeze();
            return brush;
        }

        private static Pen Frozen(Pen pen)
        {
            pen.Freeze();
            return pen;
        }
    }
}
