package id.ruangmuse.hub;

public final class MonitorViewportTest {
    private static void verify(int width, int height, float density) {
        MonitorViewport page = MonitorViewport.fit(width, height, density);
        if (width<=0 || height<=0) {
            if(page.width!=0 || page.height!=0) throw new AssertionError("empty size");
            return;
        }
        if (page.width < Math.round(360*density) || page.scale > 1f || page.scale <= 0)
            throw new AssertionError("phone width or scale");
        double renderedWidth = page.width * page.scale, renderedHeight = page.height * page.scale;
        if (Math.abs(renderedWidth-width) > 0.01 || renderedHeight < height-0.01 || renderedHeight > height+1.01)
            throw new AssertionError("panel clipping at "+width+" x "+height);
        if (width >= Math.round(360*density) && height >= Math.round(420*density) && page.scale!=1f)
            throw new AssertionError("full-size panel should not shrink");
    }
    public static void main(String[] args) {
        int count = 0;
        for(float density:new float[]{1,1.5f,2,2.625f,3,3.5f,4}){
            for(int width:new int[]{0,1,156,176,192,205,240,300,356,360,390,420,540,640,840}){
                for(int height:new int[]{0,1,97,110,160,240,285,320,380,420,640,820}){
                    verify(Math.round(width*density), Math.round(height*density), density);
                    count++;
                }
            }
        }
        verify(280,454,1.6f);
        verify(280,491,1.6f);
        System.out.println("PASS: "+(count+2)+" monitor viewport cases");
    }
}
