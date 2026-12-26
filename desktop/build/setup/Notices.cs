using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Documents;
using System.Windows.Media;

namespace OpenScienceSetup
{
    // Sets the licence text as readable paragraphs. Only line breaks and indents
    // change; every word of the source text is kept in order.
    internal static class Notices
    {
        private static readonly Regex Numbered = new Regex(@"^\d+\.\s");
        private static readonly Regex Section = new Regex(@"^(\d+\.\s[A-Z][A-Za-z ,'-]*\.)(\s.*)?$", RegexOptions.Singleline);

        public static FlowDocument Build(string source)
        {
            var document = new FlowDocument
            {
                FontFamily = (FontFamily)Application.Current.FindResource("TextFace"),
                FontSize = 14,
                LineHeight = 23,
                TextAlignment = TextAlignment.Left,
                IsOptimalParagraphEnabled = false,
            };
            foreach (List<string> block in Blocks(source))
            {
                if (Numbered.IsMatch(block[0].Trim()) && block.Count > 1 && Numbered.IsMatch(block[1].Trim()))
                {
                    foreach (string line in block) document.Blocks.Add(Item(line.Trim()));
                    continue;
                }
                string text = Join(block);
                if (IsHeading(text, block, document.Blocks.Count == 0)) document.Blocks.Add(Heading(text, document.Blocks.Count == 0));
                else document.Blocks.Add(Paragraph(text));
            }
            document.Blocks.LastBlock.Margin = new Thickness(0, 0, 0, 16);
            return document;
        }

        private static IEnumerable<List<string>> Blocks(string source)
        {
            var block = new List<string>();
            foreach (string raw in source.Replace("\r\n", "\n").Split('\n'))
            {
                string line = raw.TrimEnd();
                bool divider = line.Length > 20 && line.Trim('-').Length == 0;
                if (line.Trim().Length > 0 && !divider)
                {
                    block.Add(line);
                    continue;
                }
                if (block.Count > 0) yield return block;
                block = new List<string>();
            }
            if (block.Count > 0) yield return block;
        }

        private static string Join(List<string> block)
        {
            var text = new StringBuilder();
            foreach (string line in block)
            {
                if (text.Length > 0) text.Append(' ');
                text.Append(line.Trim());
            }
            return text.ToString();
        }

        private static bool IsHeading(string text, List<string> block, bool first)
        {
            if (first) return true;
            if (text.StartsWith("Apache License", StringComparison.Ordinal) && text.Length < 100) return true;
            if (text == "Please read before installing") return true;
            return block.Count == 1 && text.Length < 80 && text == text.ToUpperInvariant() && Regex.IsMatch(text, "[A-Z]{4}");
        }

        private static Block Heading(string text, bool first)
        {
            var heading = new Paragraph(new Run(text));
            heading.FontSize = 16;
            heading.LineHeight = 24;
            heading.FontWeight = FontWeights.SemiBold;
            heading.Foreground = (Brush)Application.Current.FindResource("Ink");
            heading.Margin = new Thickness(0, first ? 16 : 24, 0, 10);
            heading.KeepWithNext = true;
            return heading;
        }

        private static Block Item(string text)
        {
            var item = new Paragraph(new Run(text));
            item.Margin = new Thickness(16, 0, 0, 6);
            item.TextIndent = -16;
            return item;
        }

        private static Block Paragraph(string text)
        {
            var paragraph = new Paragraph();
            Match section = Section.Match(text);
            if (section.Success)
            {
                var title = new Run(section.Groups[1].Value);
                title.FontWeight = FontWeights.SemiBold;
                title.Foreground = (Brush)Application.Current.FindResource("Ink");
                paragraph.Inlines.Add(title);
                paragraph.Inlines.Add(new Run(section.Groups[2].Value));
                paragraph.Margin = new Thickness(0, 14, 0, 10);
            }
            else
            {
                paragraph.Inlines.Add(new Run(text));
                paragraph.Margin = new Thickness(0, 0, 0, 10);
            }
            return paragraph;
        }
    }
}
