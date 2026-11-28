# scripts/generate_botw_icons.py
# Generates authentic Zelda BOTW style pure white PNG icons for mobile HUD
import os
from PIL import Image, ImageDraw

repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))
out_dir = os.path.join(repo_root, 'Código Fonte - Aion Web Port', 'frontend', 'assets', 'icons', 'botw')
os.makedirs(out_dir, exist_ok=True)

def create_attack_icon():
    # 128x128 crisp white sword/blade
    size = 128
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    # Diagonal sword from (32, 96) to (96, 32)
    # Blade tip at (102, 26)
    # Blade body
    blade = [(98, 24), (104, 30), (56, 78), (50, 72)]
    draw.polygon(blade, fill=(255, 255, 255, 255))
    # Blade tip triangle
    draw.polygon([(98, 24), (104, 30), (108, 20)], fill=(255, 255, 255, 255))
    # Crossguard
    guard = [(44, 62), (64, 82), (58, 88), (38, 68)]
    draw.polygon(guard, fill=(255, 255, 255, 255))
    # Hilt
    hilt = [(48, 78), (34, 92), (28, 86), (42, 72)]
    draw.polygon(hilt, fill=(255, 255, 255, 255))
    # Pommel
    draw.ellipse((22, 90, 32, 100), fill=(255, 255, 255, 255))
    
    # Secondary subtle accent / slash streak
    draw.line([(70, 40), (88, 58)], fill=(255, 255, 255, 220), width=3)
    draw.line([(36, 40), (88, 92)], fill=(255, 255, 255, 140), width=2)
    img.save(os.path.join(out_dir, 'attack.png'))

def create_target_icon():
    # 128x128 crisp white crosshair / target reticle
    size = 128
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    center = size // 2
    
    # Outer circle
    draw.ellipse((22, 22, 106, 106), outline=(255, 255, 255, 255), width=4)
    # Inner circle
    draw.ellipse((46, 46, 82, 82), outline=(255, 255, 255, 255), width=3)
    # Center dot
    draw.ellipse((60, 60, 68, 68), fill=(255, 255, 255, 255))
    
    # 4 Reticle ticks extending outwards
    draw.line([(center, 12), (center, 30)], fill=(255, 255, 255, 255), width=4)
    draw.line([(center, 98), (center, 116)], fill=(255, 255, 255, 255), width=4)
    draw.line([(12, center), (30, center)], fill=(255, 255, 255, 255), width=4)
    draw.line([(98, center), (116, center)], fill=(255, 255, 255, 255), width=4)
    
    img.save(os.path.join(out_dir, 'target.png'))

def create_jump_icon():
    # 128x128 crisp white jumping figure silhouette (leaping daeva)
    size = 128
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    
    # Head
    draw.ellipse((56, 18, 72, 34), fill=(255, 255, 255, 255))
    # Torso (angled leaping forward)
    torso = [(60, 36), (68, 36), (64, 66), (56, 66)]
    draw.polygon(torso, fill=(255, 255, 255, 255))
    # Arms raised upward/back in leaping pose
    draw.line([(62, 40), (84, 28), (94, 38)], fill=(255, 255, 255, 255), width=5)
    draw.line([(60, 42), (40, 34), (32, 46)], fill=(255, 255, 255, 255), width=5)
    # Front leg bent forward
    draw.line([(62, 64), (78, 76), (90, 72)], fill=(255, 255, 255, 255), width=5)
    # Back leg extended back/down
    draw.line([(58, 64), (46, 82), (38, 102)], fill=(255, 255, 255, 255), width=5)
    
    # Wind/jump motion arc underneath
    draw.arc((30, 94, 98, 118), start=200, end=340, fill=(255, 255, 255, 220), width=4)
    draw.arc((42, 106, 86, 122), start=210, end=330, fill=(255, 255, 255, 160), width=3)
    
    img.save(os.path.join(out_dir, 'jump.png'))

def create_sit_icon():
    # 128x128 crisp white meditating/sitting figure
    size = 128
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    
    # Head
    draw.ellipse((56, 26, 72, 42), fill=(255, 255, 255, 255))
    # Torso
    draw.polygon([(60, 44), (68, 44), (66, 76), (62, 76)], fill=(255, 255, 255, 255))
    # Arms resting on knees
    draw.line([(61, 48), (44, 60), (40, 76)], fill=(255, 255, 255, 255), width=4)
    draw.line([(67, 48), (84, 60), (88, 76)], fill=(255, 255, 255, 255), width=4)
    # Crossed legs / base
    draw.polygon([(36, 78), (92, 78), (96, 88), (32, 88)], fill=(255, 255, 255, 255))
    draw.ellipse((30, 80, 98, 96), outline=(255, 255, 255, 255), width=4)
    
    # Ground resting line
    draw.line([(24, 102), (104, 102)], fill=(255, 255, 255, 200), width=3)
    img.save(os.path.join(out_dir, 'sit.png'))

def create_mic_icon():
    # 128x128 crisp white microphone icon
    size = 128
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    center = size // 2
    
    # Mic capsule
    draw.rounded_rectangle((52, 24, 76, 68), radius=12, fill=(255, 255, 255, 255))
    # U-shape holder arc
    draw.arc((40, 36, 88, 82), start=0, end=180, fill=(255, 255, 255, 255), width=5)
    # Stand stem
    draw.line([(center, 82), (center, 100)], fill=(255, 255, 255, 255), width=5)
    # Base
    draw.line([(46, 100), (82, 100)], fill=(255, 255, 255, 255), width=5)
    
    img.save(os.path.join(out_dir, 'mic.png'))

def create_skills_icon():
    # 128x128 crisp white chevron / tier expand icon
    size = 128
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    center = size // 2
    
    # Dual upward Sheikah arrows/chevrons
    draw.line([(36, 56), (center, 34), (92, 56)], fill=(255, 255, 255, 255), width=6)
    draw.line([(36, 80), (center, 58), (92, 80)], fill=(255, 255, 255, 255), width=6)
    img.save(os.path.join(out_dir, 'skills.png'))

if __name__ == '__main__':
    create_attack_icon()
    create_target_icon()
    create_jump_icon()
    create_sit_icon()
    create_mic_icon()
    create_skills_icon()
    print('BOTW pure white icons generated successfully.')
